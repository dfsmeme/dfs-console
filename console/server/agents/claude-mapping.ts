import type { PermissionResult, SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import type {
  ApprovalRequest,
  FileChange,
  ItemStatus,
  PlanStep,
  Question,
  QuestionAnswer,
  ThreadItem,
} from '../../shared/api.ts'
import {
  type AgentSink,
  type ApprovalAnswer,
  clipOutput,
  compactJson,
  contentImages,
  isSavedImageNote,
  settledStatus,
  storeImages,
} from './types.ts'

export type ClaudeToolKind = 'command' | 'file_change' | 'file_read' | 'plan' | 'question' | 'tool'

const TOOL_KINDS: Record<string, ClaudeToolKind> = {
  bash: 'command',
  edit: 'file_change',
  write: 'file_change',
  multiedit: 'file_change',
  notebookedit: 'file_change',
  read: 'file_read',
  grep: 'file_read',
  glob: 'file_read',
  ls: 'file_read',
  todowrite: 'plan',
  askuserquestion: 'question',
}

export function classifyClaudeTool(name: string): ClaudeToolKind {
  return TOOL_KINDS[name.toLowerCase().replaceAll(/[\s_-]/g, '')] ?? 'tool'
}

type Input = Record<string, unknown>

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

export type LocateEdit = (path: string, before: string) => number | null

function hunkHeader(start: number, removed: number, added: number) {
  return `@@ -${removed ? start : start - 1},${removed} +${added ? start : start - 1},${added} @@`
}

export function lineDiff(before: string, after: string, start: number | null = null) {
  const removed = before ? before.split('\n').map((line) => `-${line}`) : []
  const added = after ? after.split('\n').map((line) => `+${line}`) : []
  const header = start === null ? [] : [hunkHeader(start, removed.length, added.length)]
  return clipOutput([...header, ...removed, ...added].join('\n'))
}

function editDiff(path: string, edit: Input, locate: LocateEdit | null) {
  const before = text(edit.old_string)
  return lineDiff(before, text(edit.new_string), before && locate ? locate(path, before) : null)
}

export function claudeFileChanges(toolName: string, input: Input, locate: LocateEdit | null = null): FileChange[] {
  const name = toolName.toLowerCase()
  const path = text(input.file_path) || text(input.notebook_path)
  if (name === 'edit') return [{ path, kind: 'update', diff: editDiff(path, input, locate) }]
  if (name === 'multiedit') {
    const edits = Array.isArray(input.edits) ? (input.edits as Input[]) : []
    const diff = edits.map((edit) => editDiff(path, edit, locate)).join('\n')
    return [{ path, kind: 'update', diff }]
  }
  if (name === 'write') return [{ path, kind: 'update', diff: lineDiff('', text(input.content), locate ? 1 : null) }]
  if (name === 'notebookedit') {
    const kind = input.edit_mode === 'delete' ? 'delete' : 'update'
    return [{ path, kind, diff: lineDiff('', text(input.new_source)) }]
  }
  return [{ path, kind: 'update', diff: null }]
}

function readTarget(toolName: string, input: Input) {
  const name = toolName.toLowerCase()
  if (name === 'grep') return [text(input.pattern), text(input.path) || text(input.glob)].filter(Boolean).join(' · ')
  if (name === 'glob') return [text(input.pattern), text(input.path)].filter(Boolean).join(' · ')
  return text(input.file_path) || text(input.path) || compactJson(input)
}

const PLAN_STATUSES: Record<string, PlanStep['status']> = {
  pending: 'pending',
  in_progress: 'in_progress',
  completed: 'completed',
}

export function claudePlanSteps(input: Input): PlanStep[] {
  const todos = Array.isArray(input.todos) ? (input.todos as Input[]) : []
  return todos.map((todo) => ({
    text: text(todo.content) || text(todo.activeForm),
    status: PLAN_STATUSES[text(todo.status)] ?? 'pending',
  }))
}

const MCP_TOOL_NAME = /^mcp__(.+?)__(.+)$/

export function displayToolName(toolName: string) {
  const match = MCP_TOOL_NAME.exec(toolName)
  return match ? `${match[1]}/${match[2]}` : toolName
}

export function isMcpToolOf(toolName: string, servers: readonly string[]) {
  return servers.some((server) => toolName.startsWith(`mcp__${server}__`))
}

export function claudeToolImages(content: unknown, toolResult: unknown) {
  const fromContent = contentImages(content)
  if (fromContent.length) return fromContent
  if (Array.isArray(toolResult)) return contentImages(toolResult)
  if (toolResult && typeof toolResult === 'object') return contentImages((toolResult as Input).content)
  return []
}

export function claudeToolItem(toolName: string, input: Input): ThreadItem {
  const kind = classifyClaudeTool(toolName)
  if (kind === 'command')
    return { type: 'command', command: text(input.command), output: '', exitCode: null, status: 'running' }
  if (kind === 'file_change')
    return { type: 'file_change', changes: claudeFileChanges(toolName, input), status: 'running' }
  if (kind === 'file_read')
    return { type: 'file_read', tool: toolName, target: readTarget(toolName, input), status: 'running' }
  if (kind === 'plan') return { type: 'plan', explanation: null, steps: claudePlanSteps(input) }
  return { type: 'tool', name: displayToolName(toolName), input: compactJson(input), output: '', status: 'running' }
}

function questionOf(raw: unknown): Question | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Input
  const question = text(value.question).trim()
  if (!question) return null
  const options = (Array.isArray(value.options) ? (value.options as unknown[]) : []).flatMap((option) => {
    if (!option || typeof option !== 'object') return []
    const label = text((option as Input).label).trim()
    if (!label) return []
    const preview = text((option as Input).preview)
    return [{ label, description: text((option as Input).description), ...(preview ? { preview } : {}) }]
  })
  return { header: text(value.header).trim(), question, options, multiSelect: value.multiSelect === true }
}

export function claudeQuestions(input: Input): Question[] {
  const raw = Array.isArray(input.questions) ? (input.questions as unknown[]) : []
  return raw.flatMap((question) => {
    const parsed = questionOf(question)
    return parsed ? [parsed] : []
  })
}

function answerText(answer: QuestionAnswer) {
  return [...answer.picked, ...(answer.other ? [answer.other] : [])].join(', ')
}

export function claudeQuestionAnswers(questions: readonly Question[], answers: readonly QuestionAnswer[]) {
  const byQuestion: Record<string, string> = {}
  const annotations: Record<string, { preview?: string; notes?: string }> = {}
  for (const [index, question] of questions.entries()) {
    const answer = answers[index]
    if (!answer) continue
    byQuestion[question.question] = answerText(answer)
    const picked = question.multiSelect
      ? undefined
      : question.options.find((option) => option.label === answer.picked[0])?.preview
    const note = answer.note ?? undefined
    if (picked || note)
      annotations[question.question] = { ...(picked ? { preview: picked } : {}), ...(note ? { notes: note } : {}) }
  }
  return { answers: byQuestion, ...(Object.keys(annotations).length ? { annotations } : {}) }
}

export function claudeApprovalRequest(
  toolName: string,
  input: Input,
  options: { title?: string; decisionReason?: string; locate?: LocateEdit } = {},
): ApprovalRequest {
  const kind = classifyClaudeTool(toolName)
  if (kind === 'question') return { kind: 'question', questions: claudeQuestions(input) }
  if (kind === 'command') {
    return { kind: 'command', command: text(input.command), cwd: null, reason: text(input.description) || null }
  }
  if (kind === 'file_change') {
    return { kind: 'file_change', changes: claudeFileChanges(toolName, input, options.locate ?? null), reason: null }
  }
  return {
    kind: 'tool',
    name: toolName,
    input: compactJson(input),
    reason: options.title || options.decisionReason || null,
  }
}

function questionResult(answer: ApprovalAnswer, input: Input, toolUseID: string): PermissionResult {
  if (answer.decision === 'accept') {
    return {
      behavior: 'allow',
      updatedInput: { ...input, ...claudeQuestionAnswers(claudeQuestions(input), answer.answers ?? []) },
      toolUseID,
    }
  }
  if (answer.decision === 'cancel') {
    return { behavior: 'deny', message: 'User cancelled tool execution.', toolUseID, interrupt: true }
  }
  const feedback = answer.feedback?.trim()
  return {
    behavior: 'deny',
    message: feedback
      ? `The user did not answer these questions and sent this message instead:\n${feedback}`
      : 'The user did not answer these questions.',
    toolUseID,
  }
}

export function claudePermissionResult(
  answer: ApprovalAnswer,
  input: Input,
  toolUseID: string,
  toolName = '',
): PermissionResult {
  if (classifyClaudeTool(toolName) === 'question') return questionResult(answer, input, toolUseID)
  if (answer.decision === 'accept') return { behavior: 'allow', updatedInput: input, toolUseID }
  const feedback = answer.feedback?.trim()
  return {
    behavior: 'deny',
    message: feedback
      ? `The user declined this tool call and said:\n${feedback}`
      : answer.decision === 'cancel'
        ? 'User cancelled tool execution.'
        : 'User declined tool execution.',
    toolUseID,
    ...(answer.decision === 'cancel' ? { interrupt: true } : {}),
  }
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((part) =>
      part && typeof part === 'object' && (part as Input).type === 'text' ? text((part as Input).text) : '',
    )
    .filter((value) => value && !isSavedImageNote(value))
    .join('\n')
}

function commandOutput(toolResult: unknown, fallback: string) {
  if (!toolResult || typeof toolResult !== 'object') return fallback
  const result = toolResult as Input
  const stdout = text(result.stdout)
  const stderr = text(result.stderr)
  const joined = [stdout, stderr].filter(Boolean).join('\n')
  return joined || fallback
}

export type MapperOutput = Pick<AgentSink, 'item' | 'image'>

interface StreamBlock {
  itemId: string
  kind: 'assistant' | 'reasoning'
}

interface ToolState {
  name: string
  item: ThreadItem
}

type Block = { type: string; [key: string]: unknown }

const TOOL_ERROR = /^<tool_use_error>([\s\S]*)<\/tool_use_error>$/

export function toolErrorText(output: string) {
  return TOOL_ERROR.exec(output.trim())?.[1]?.trim() ?? output
}

export class ClaudeTurnMapper {
  readonly #out: MapperOutput
  readonly #planId: string
  #messageId: string | null = null
  readonly #streamBlocks = new Map<number, StreamBlock>()
  readonly #streamCounts = new Map<string, number>()
  readonly #snapshotCounts = new Map<string, number>()
  readonly #texts = new Map<string, string>()
  readonly #openTexts = new Map<string, 'assistant' | 'reasoning'>()
  readonly #tools = new Map<string, ToolState>()
  readonly #declined = new Set<string>()

  constructor(out: MapperOutput, turnId: string) {
    this.#out = out
    this.#planId = `plan:${turnId}`
  }

  #nextIndex(counts: Map<string, number>, key: string) {
    const index = counts.get(key) ?? 0
    counts.set(key, index + 1)
    return index
  }

  #emitText(itemId: string, kind: 'assistant' | 'reasoning', value: string, streaming: boolean) {
    this.#texts.set(itemId, value)
    if (streaming) this.#openTexts.set(itemId, kind)
    else this.#openTexts.delete(itemId)
    if (!value && streaming) return
    if (!value && kind === 'reasoning') return
    this.#out.item(itemId, { type: kind, text: value, streaming }, streaming)
  }

  #toolItemId(toolUseId: string, name: string) {
    return classifyClaudeTool(name) === 'plan' ? this.#planId : toolUseId
  }

  ensureTool(toolUseId: string, name: string, input: Input) {
    if (this.#tools.has(toolUseId) || classifyClaudeTool(name) === 'question') return
    const item = claudeToolItem(name, input)
    this.#tools.set(toolUseId, { name, item })
    this.#out.item(this.#toolItemId(toolUseId, name), item)
  }

  markDeclined(toolUseId: string) {
    this.#declined.add(toolUseId)
  }

  #completeTool(toolUseId: string, content: unknown, isError: boolean, toolResult: unknown) {
    const tool = this.#tools.get(toolUseId)
    if (!tool) return
    const status: ItemStatus = this.#declined.has(toolUseId) ? 'declined' : isError ? 'failed' : 'completed'
    const output = clipOutput(resultText(content))
    const item = tool.item
    let next: ThreadItem
    if (item.type === 'command') {
      next = { ...item, output: clipOutput(commandOutput(toolResult, output)), status }
    } else if (item.type === 'file_change') {
      const created = toolResult && typeof toolResult === 'object' && (toolResult as Input).type === 'create'
      next = {
        ...item,
        changes: created ? item.changes.map((change) => ({ ...change, kind: 'add' as const })) : item.changes,
        status,
        ...(status === 'failed' && output ? { error: toolErrorText(output) } : {}),
      }
    } else if (item.type === 'file_read') {
      next = { ...item, status }
    } else if (item.type === 'tool') {
      const images = storeImages(this.#out, claudeToolImages(content, toolResult))
      next = images.length ? { ...item, output, status, images } : { ...item, output, status }
    } else {
      return
    }
    tool.item = next
    this.#out.item(this.#toolItemId(toolUseId, tool.name), next)
  }

  finish(status: 'completed' | 'interrupted' | 'failed') {
    for (const [itemId, kind] of [...this.#openTexts])
      this.#emitText(itemId, kind, this.#texts.get(itemId) ?? '', false)
    for (const [toolUseId, tool] of this.#tools) {
      const item = tool.item
      if (!('status' in item) || item.status !== 'running') continue
      const next = { ...item, status: settledStatus(status) } as ThreadItem
      tool.item = next
      this.#out.item(this.#toolItemId(toolUseId, tool.name), next)
    }
  }

  handle(message: SDKMessage) {
    if (message.type === 'stream_event') {
      if (message.parent_tool_use_id) return
      this.#handleStream(message.event as unknown as Block)
      return
    }
    if (message.type === 'assistant') {
      if (message.parent_tool_use_id) return
      this.#handleSnapshot(message.message.id, message.message.content as unknown as Block[])
      return
    }
    if (message.type === 'user') {
      if (message.parent_tool_use_id) return
      const content = (message.message as { content?: unknown }).content
      if (!Array.isArray(content)) return
      for (const block of content as Block[]) {
        if (block.type !== 'tool_result') continue
        this.#completeTool(text(block.tool_use_id), block.content, block.is_error === true, message.tool_use_result)
      }
    }
  }

  #handleStream(event: Block) {
    if (event.type === 'message_start') {
      this.#messageId = text((event.message as Input | undefined)?.id) || null
      this.#streamBlocks.clear()
      return
    }
    const index = typeof event.index === 'number' ? event.index : -1
    if (event.type === 'content_block_start' && this.#messageId) {
      const block = event.content_block as Block
      if (block.type !== 'text' && block.type !== 'thinking') return
      const kind = block.type === 'text' ? 'assistant' : 'reasoning'
      const key = `${this.#messageId}:${block.type}`
      const itemId = `${this.#messageId}:${block.type}:${this.#nextIndex(this.#streamCounts, key)}`
      this.#streamBlocks.set(index, { itemId, kind })
      this.#emitText(itemId, kind, text(block.type === 'text' ? block.text : block.thinking), true)
      return
    }
    if (event.type === 'content_block_delta') {
      const target = this.#streamBlocks.get(index)
      const delta = event.delta as Block
      if (!target) return
      const piece =
        delta.type === 'text_delta' ? text(delta.text) : delta.type === 'thinking_delta' ? text(delta.thinking) : ''
      if (!piece) return
      this.#emitText(target.itemId, target.kind, (this.#texts.get(target.itemId) ?? '') + piece, true)
      return
    }
    if (event.type === 'content_block_stop') {
      const target = this.#streamBlocks.get(index)
      if (!target) return
      this.#streamBlocks.delete(index)
      if (!this.#openTexts.has(target.itemId)) return
      this.#emitText(target.itemId, target.kind, this.#texts.get(target.itemId) ?? '', false)
    }
  }

  #handleSnapshot(messageId: string, blocks: Block[]) {
    for (const block of blocks) {
      if (block.type === 'text' || block.type === 'thinking') {
        const kind = block.type === 'text' ? 'assistant' : 'reasoning'
        const key = `${messageId}:${block.type}`
        const itemId = `${messageId}:${block.type}:${this.#nextIndex(this.#snapshotCounts, key)}`
        const snapshot = text(block.type === 'text' ? block.text : block.thinking)
        const streamed = this.#texts.get(itemId)
        if (streamed !== undefined && (!snapshot || snapshot === streamed)) {
          if (this.#openTexts.has(itemId)) this.#emitText(itemId, kind, streamed, false)
        } else {
          this.#emitText(itemId, kind, snapshot, false)
        }
        continue
      }
      if (block.type === 'tool_use') this.ensureTool(text(block.id), text(block.name), (block.input as Input) ?? {})
    }
  }
}
