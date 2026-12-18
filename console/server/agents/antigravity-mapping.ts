import { isDeepStrictEqual } from 'node:util'
import { copyOf } from '@dfs/contracts'
import type {
  AgentFailure,
  ApprovalRequest,
  FileChange,
  ItemStatus,
  ModelOption,
  PermissionMode,
  PlanStep,
  Question,
  QuestionAnswer,
  ThreadItem,
} from '../../shared/api.ts'
import { EFFORT_ORDER, sortEfforts } from '../../shared/model-traits.ts'
import { antigravityMappingCopy } from '../copy/agents/antigravity-mapping.ts'
import type { AgentMcpServer } from '../plugins/agent-tools.ts'
import { type LocateEdit, lineDiff } from './claude-mapping.ts'
import { failureOf, ProcessExitedError } from './failure.ts'
import { type AgentImage, type ApprovalAnswer, clipOutput, compactJson } from './types.ts'

type Fields = Record<string, unknown>

export const AGY_MIN_VERSION = '1.5.15'

export const AGY_SESSION_MODES: Record<PermissionMode, string> = {
  supervised: 'default',
  'auto-accept-edits': 'accept-edits',
  auto: 'auto',
  'full-access': 'accept-edits',
}

export const AGY_AUTH_REQUIRED = -32000

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function fields(value: unknown): Fields {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : {}
}

function versionParts(version: string) {
  return (/(\d+)\.(\d+)\.(\d+)/.exec(version) ?? []).slice(1, 4).map(Number)
}

export function agyVersionTooOld(version: string | null) {
  if (!version) return false
  const current = versionParts(version)
  const minimum = versionParts(AGY_MIN_VERSION)
  if (current.length < 3) return false
  for (let index = 0; index < 3; index++) {
    const difference = (current[index] ?? 0) - (minimum[index] ?? 0)
    if (difference !== 0) return difference < 0
  }
  return false
}

const EFFORT_SUFFIX = new RegExp(`^(.+)-(${EFFORT_ORDER.join('|')})$`)
const EFFORT_NAME = /^(.+?)\s*\([^)]*\)$/

export function agyVariant(id: string) {
  const match = EFFORT_SUFFIX.exec(id)
  return { family: match?.[1] ?? id, effort: match?.[2] ?? null }
}

export function agyModels(output: string): ModelOption[] {
  const families = new Map<string, ModelOption>()
  for (const line of output.split('\n')) {
    const [rawId, ...rest] = line.replace(/\r$/, '').split('\t')
    const id = rawId?.trim() ?? ''
    if (!id || /\s/.test(id) || !rest.length) continue
    const name = rest.join('\t').trim() || id
    const { family, effort } = agyVariant(id)
    const known = families.get(family)
    const option: ModelOption = known ?? {
      id: family,
      name: effort ? (EFFORT_NAME.exec(name)?.[1] ?? name) : name,
      description: null,
      efforts: [],
      defaultEffort: null,
      fast: false,
      ultracode: false,
    }
    if (effort) option.efforts = sortEfforts([...option.efforts, effort])
    families.set(family, option)
  }
  return [...families.values()]
}

export function agyMcpServers(servers: readonly AgentMcpServer[]) {
  return servers.map((server) => ({
    type: 'http',
    name: server.name,
    url: server.url,
    headers: Object.entries(server.headers).map(([name, value]) => ({ name, value })),
  }))
}

export function agyPrompt(value: string, images: readonly AgentImage[] = []) {
  return [
    ...(value ? [{ type: 'text', text: value }] : []),
    ...images.map((image) => ({ type: 'image', data: image.data, mimeType: image.mimeType })),
  ]
}

export function agyToolStatus(value: unknown): ItemStatus {
  const status = text(value)
  if (status === 'completed') return 'completed'
  if (status === 'failed') return 'failed'
  return 'running'
}

const AGY_SERVER_SUFFIX = /_[0-9a-f]{6,16}$/
const AGY_TOOL_SUFFIX = /^[0-9a-f]{6,16}_/

export function agyServerName(name: string, servers: readonly string[]) {
  if (servers.includes(name)) return name
  const base = name.replace(AGY_SERVER_SUFFIX, '')
  return servers.includes(base) ? base : name
}

export function agyMcpTool(name: string, servers: readonly string[]) {
  const server = [...servers]
    .sort((a, b) => b.length - a.length)
    .find((candidate) => name.startsWith(`mcp_${candidate}_`))
  if (!server) return null
  const rest = name.slice(`mcp_${server}_`.length)
  const suffix = rest.match(AGY_TOOL_SUFFIX)?.[0]
  return { server, tool: suffix && rest.length > suffix.length ? rest.slice(suffix.length) : rest }
}

function toolArgs(update: Fields) {
  const raw = fields(update.rawInput ?? update.args)
  const { toolSummary: _summary, ...rest } = raw
  return rest
}

const AGY_MCP_CALL = 'call_mcp_tool'
const MCP_TITLE = 'MCP Tool '

interface AgyMcpCall {
  server: string
  tool: string
  args: Fields
}

export function agyMcpCall(update: Fields, servers: readonly string[]): AgyMcpCall | null {
  const name = text(update.name)
  const named = agyMcpTool(name, servers)
  if (named) return { ...named, args: toolArgs(update) }
  const raw = toolArgs(update)
  const title = text(update.title)
  const server = text(raw.ServerName)
  const tool = text(raw.ToolName) || (title.startsWith(MCP_TITLE) ? title.slice(MCP_TITLE.length).trim() : '')
  if (!server || !tool || (name !== AGY_MCP_CALL && !title.startsWith(MCP_TITLE))) return null
  return { server: agyServerName(server, servers), tool, args: fields(raw.Arguments) }
}

export interface AgyToolUpdate {
  data: Fields
  conflict: boolean
}

function disagree(a: Fields, b: Fields) {
  return Object.keys(b).some((key) => Object.hasOwn(a, key) && !isDeepStrictEqual(a[key], b[key]))
}

export function mergeAgyTool(previous: AgyToolUpdate | undefined, update: Fields): AgyToolUpdate {
  const before = previous?.data ?? {}
  const data = { ...before, ...update }
  const name = text(data.name)
  const title = text(data.title)
  const changedName = Boolean(before.name && update.name && before.name !== update.name)
  if (previous?.conflict || changedName) return { data: update, conflict: true }
  if (name && name !== AGY_MCP_CALL && !name.startsWith('mcp_') && !title.startsWith(MCP_TITLE)) {
    return { data, conflict: false }
  }
  let input: Fields = {}
  let args: Fields = {}
  for (const source of [before.rawInput, before.args, update.args, update.rawInput]) {
    if (source == null) continue
    if (fields(source) !== source) return { data: update, conflict: true }
    const { Arguments: nested, toolSummary, ...rest } = fields(source)
    if (nested !== undefined && fields(nested) !== nested) return { data: update, conflict: true }
    if (disagree(input, rest) || disagree(args, fields(nested))) return { data: update, conflict: true }
    input = { ...input, ...rest }
    if (toolSummary !== undefined) input.toolSummary = toolSummary
    if (nested !== undefined) {
      args = { ...args, ...fields(nested) }
      input.Arguments = args
    }
  }
  const titled = title.startsWith(MCP_TITLE) ? title.slice(MCP_TITLE.length).trim() : ''
  const previousTitle = text(before.title)
  const conflict = Boolean(
    (titled && input.ToolName && titled !== input.ToolName) ||
      (titled && previousTitle.startsWith(MCP_TITLE) && previousTitle.slice(MCP_TITLE.length).trim() !== titled) ||
      (name && name !== AGY_MCP_CALL && (input.ServerName || input.ToolName)) ||
      (name && input.CommandLine !== undefined) ||
      (name.startsWith('mcp_') && title.startsWith('Run mcp_') && title !== `Run ${name}`),
  )
  return { data: { ...data, rawInput: input }, conflict }
}

export function agyRegisteredTool(update: Fields, servers: readonly string[]) {
  const call = agyMcpCall(update, servers)
  if (!call?.tool || !servers.includes(call.server)) return null
  const name = text(update.name)
  if (name === `mcp_${call.server}_${call.tool}`) {
    if (servers.some((other) => other !== call.server && name.startsWith(`mcp_${other}_`))) return null
    const title = text(update.title)
    if (title.startsWith(MCP_TITLE) && title.slice(MCP_TITLE.length).trim() !== call.tool) return null
    return call
  }
  const input = toolArgs(update)
  return update.name === AGY_MCP_CALL && input.ServerName === call.server && input.ToolName === call.tool ? call : null
}

export type AgyReadOutput = (path: string) => string | null

const OFFLOADED = /\[Resource offloaded to file:\/\/([^\]\s]+)\]/g

export function agyOffloadedFiles(output: string) {
  return [...output.matchAll(OFFLOADED)].map((match) => decodeURIComponent(match[1] as string))
}

function linkedText(block: Fields, read: AgyReadOutput | null) {
  const uri = text(block.uri)
  if (block.type !== 'resource_link' || !read || !uri.startsWith('file://')) return ''
  try {
    return read(decodeURIComponent(new URL(uri).pathname)) ?? ''
  } catch {
    return ''
  }
}

export function agyToolOutputText(update: Fields, read: AgyReadOutput | null = null) {
  const content = Array.isArray(update.content) ? (update.content as Fields[]) : []
  const texts = content
    .filter((part) => part.type === 'content')
    .map((part) => text(fields(part.content).text) || linkedText(fields(part.content), read))
    .filter(Boolean)
  if (texts.length) return texts.join('\n')
  if (typeof update.rawOutput === 'string') return update.rawOutput
  return ''
}

function toolOutput(update: Fields, read: AgyReadOutput | null) {
  return clipOutput(agyToolOutputText(update, read).replace(OFFLOADED, '').trim())
}

function commandOutput(update: Fields) {
  const raw = fields(update.rawOutput)
  const output = text(raw.output) || agyToolOutputText(update)
  const body = /\n\nCommand output:\n([\s\S]*)$/.exec(output)?.[1] ?? output
  return clipOutput(body.replaceAll('\r\n', '\n'))
}

function commandExit(update: Fields) {
  const raw = fields(update.rawOutput)
  const code = raw.exit_code ?? raw.exitCode
  return typeof code === 'number' ? code : null
}

function editChanges(name: string, update: Fields, locate: LocateEdit | null): FileChange[] {
  const args = toolArgs(update)
  const path =
    text(args.Path) || text(args.TargetFile) || text(fields((update.locations as Fields[] | undefined)?.[0]).path)
  if (name === 'write_file') {
    return [{ path, kind: 'update', diff: lineDiff('', text(args.Content), locate ? 1 : null) }]
  }
  if (name === 'edit_file' && typeof args.Target === 'string') {
    const before = args.Target
    return [
      {
        path,
        kind: 'update',
        diff: lineDiff(before, text(args.Replacement), before && locate ? locate(path, before) : null),
      },
    ]
  }
  const diffs = (Array.isArray(update.content) ? (update.content as Fields[]) : []).filter(
    (part) => part.type === 'diff',
  )
  if (diffs.length) {
    return diffs.map((part) => ({
      path: text(part.path) || path,
      kind: 'update' as const,
      diff: lineDiff(text(part.oldText), text(part.newText)),
    }))
  }
  return [{ path, kind: 'update', diff: null }]
}

const STEP_STATUSES: Record<string, PlanStep['status']> = {
  done: 'completed',
  completed: 'completed',
  in_progress: 'in_progress',
  pending: 'pending',
}

export function agySteps(update: Fields): PlanStep[] {
  const steps = Array.isArray(toolArgs(update).steps) ? (toolArgs(update).steps as Fields[]) : []
  return steps.map((step) => ({
    text: text(step.title) || text(step.content),
    status: STEP_STATUSES[text(step.status)] ?? 'pending',
  }))
}

export function agyPlan(update: Fields): ThreadItem {
  const entries = Array.isArray(update.entries) ? (update.entries as Fields[]) : []
  return {
    type: 'plan',
    explanation: null,
    steps: entries.map((entry) => ({
      text: text(entry.content),
      status: STEP_STATUSES[text(entry.status)] ?? 'pending',
    })),
  }
}

export const AGY_QUESTION_TOOL = 'ask_question'
export const AGY_STEPS_TOOL = 'update_steps'

export function agyToolItem(
  update: Fields,
  servers: readonly string[],
  locate: LocateEdit | null = null,
  readOutput: AgyReadOutput | null = null,
): ThreadItem | null {
  const name = text(update.name)
  const kind = text(update.kind)
  const status = agyToolStatus(update.status)
  if (name === AGY_QUESTION_TOOL) return null
  if (name === AGY_STEPS_TOOL) return { type: 'plan', explanation: null, steps: agySteps(update) }
  const mcp = agyMcpCall(update, servers)
  if (mcp) {
    return {
      type: 'tool',
      name: `${mcp.server}/${mcp.tool}`,
      input: compactJson(mcp.args),
      output: status === 'running' ? '' : toolOutput(update, readOutput),
      status,
    }
  }
  const args = toolArgs(update)
  if (kind === 'execute' || name === 'run_command') {
    return {
      type: 'command',
      command: text(args.CommandLine) || text(args.command) || text(update.title),
      output: status === 'running' ? '' : commandOutput(update),
      exitCode: status === 'running' ? null : commandExit(update),
      status,
    }
  }
  if (kind === 'edit' || kind === 'delete' || kind === 'move') {
    return { type: 'file_change', changes: editChanges(name, update, locate), status }
  }
  if (kind === 'read' || kind === 'search') {
    const target =
      text(args.Path) ||
      text(args.AbsolutePath) ||
      text(args.SearchPath) ||
      text(args.Query) ||
      text(fields((update.locations as Fields[] | undefined)?.[0]).path) ||
      text(update.title)
    return { type: 'file_read', tool: name || kind, target, status }
  }
  return {
    type: 'tool',
    name: name || text(update.title) || 'tool',
    input: compactJson(args),
    output: status === 'running' ? '' : toolOutput(update, readOutput),
    status,
  }
}

export function agyIsQuestionPermission(params: Fields) {
  return text(fields(params.toolCall).toolCallId).startsWith('interaction_')
}

interface PermissionOption {
  optionId: string
  name: string
  kind: string
}

function permissionOptions(params: Fields): PermissionOption[] {
  const options = Array.isArray(params.options) ? (params.options as Fields[]) : []
  return options.map((option) => ({
    optionId: text(option.optionId),
    name: text(option.name),
    kind: text(option.kind),
  }))
}

export function agyAllow(params: Fields) {
  const options = permissionOptions(params)
  const option =
    options.find((candidate) => candidate.kind === 'allow_once') ??
    options.find((candidate) => candidate.kind.startsWith('allow'))
  return option
    ? { outcome: { outcome: 'selected', optionId: option.optionId } }
    : { outcome: { outcome: 'cancelled' } }
}

export function agyPermissionResponse(params: Fields, answer: ApprovalAnswer) {
  if (answer.decision === 'cancel') return { outcome: { outcome: 'cancelled' } }
  if (answer.decision === 'accept') return agyAllow(params)
  const options = permissionOptions(params)
  const reject =
    options.find((candidate) => candidate.kind === 'reject_once') ??
    options.find((candidate) => candidate.kind.startsWith('reject'))
  return reject
    ? { outcome: { outcome: 'selected', optionId: reject.optionId } }
    : { outcome: { outcome: 'cancelled' } }
}

export function agyPermissionRequest(
  params: Fields,
  servers: readonly string[],
  locate: LocateEdit | null,
): ApprovalRequest {
  const toolCall = fields(params.toolCall)
  const item = agyToolItem(toolCall, servers, locate)
  if (item?.type === 'command') {
    const args = toolArgs(toolCall)
    return {
      kind: 'command',
      command: item.command,
      cwd: text(args.Cwd) || null,
      reason: text(fields(toolCall.rawInput).toolSummary) || null,
    }
  }
  if (item?.type === 'file_change') return { kind: 'file_change', changes: item.changes, reason: null }
  return {
    kind: 'tool',
    name: item?.type === 'tool' ? item.name : text(toolCall.name) || text(toolCall.title) || 'tool',
    input: item?.type === 'tool' ? item.input : compactJson(toolArgs(toolCall)),
    reason: text(fields(toolCall.rawInput).toolSummary) || text(toolCall.title) || null,
  }
}

export function agyInteractionQuestion(params: Fields): Question {
  const toolCall = fields(params.toolCall)
  return {
    header: '',
    question: text(toolCall.title) || copyOf(antigravityMappingCopy).questionTitle,
    options: permissionOptions(params).map((option) => ({ label: option.name, description: '' })),
    multiSelect: false,
  }
}

export function agyInteractionResponse(params: Fields, answer: ApprovalAnswer) {
  const picked = answer.decision === 'accept' ? answer.answers?.[0]?.picked[0] : undefined
  const option = permissionOptions(params).find((candidate) => candidate.name === picked)
  return option
    ? { outcome: { outcome: 'selected', optionId: option.optionId } }
    : { outcome: { outcome: 'cancelled' } }
}

interface FormChoice {
  value: string
  label: string
  description: string
}

export interface AgyFormField {
  key: string
  otherKey: string | null
  multiSelect: boolean
  choices: FormChoice[]
  type: string
}

export interface AgyForm {
  fields: AgyFormField[]
  questions: Question[]
}

function formChoices(property: Fields): FormChoice[] {
  if (property.type === 'boolean') {
    return [
      { value: 'true', label: copyOf(antigravityMappingCopy).yes, description: '' },
      { value: 'false', label: copyOf(antigravityMappingCopy).no, description: '' },
    ]
  }
  const listed = (property.type === 'array' ? fields(property.items).anyOf : property.oneOf) as Fields[] | undefined
  if (Array.isArray(listed)) {
    return listed.map((choice) => ({
      value: text(choice.const),
      label: text(choice.title) || text(choice.const),
      description: text(choice.description),
    }))
  }
  const values = (property.type === 'array' ? fields(property.items).enum : property.enum) as unknown[] | undefined
  return Array.isArray(values)
    ? values.map((value) => ({ value: String(value), label: String(value), description: '' }))
    : []
}

export function agyForm(params: Fields): AgyForm | null {
  if (params.mode !== 'form') return null
  const properties = fields(fields(params.requestedSchema).properties)
  const keys = Object.keys(properties)
  const companions = new Set(
    keys.filter((key) => key.endsWith('_other') && keys.includes(key.slice(0, -'_other'.length))),
  )
  const result: AgyForm = { fields: [], questions: [] }
  for (const key of keys) {
    if (companions.has(key)) continue
    const property = fields(properties[key])
    const otherKey = companions.has(`${key}_other`) ? `${key}_other` : null
    const field: AgyFormField = {
      key,
      otherKey,
      multiSelect: property.type === 'array',
      choices: formChoices(property),
      type: text(property.type),
    }
    result.fields.push(field)
    result.questions.push({
      header: '',
      question: text(property.title) || text(property.description) || text(params.message) || key,
      options: field.choices.map((choice) => ({ label: choice.label, description: choice.description })),
      multiSelect: field.multiSelect,
    })
  }
  return result.fields.length ? result : null
}

function answerExtra(answer: QuestionAnswer) {
  return [answer.other, answer.note].filter((part): part is string => Boolean(part?.trim())).join('\n')
}

export function agyFormResponse(form: AgyForm, answer: ApprovalAnswer) {
  if (answer.decision === 'cancel') return { action: 'cancel' }
  if (answer.decision !== 'accept') return { action: 'decline' }
  const content: Fields = {}
  for (const [index, field] of form.fields.entries()) {
    const given = answer.answers?.[index]
    if (!given) continue
    const values = given.picked.map((label) => field.choices.find((choice) => choice.label === label)?.value ?? label)
    const extra = answerExtra(given)
    if (field.multiSelect) content[field.key] = values
    else if (values[0] !== undefined) {
      content[field.key] =
        field.type === 'boolean'
          ? values[0] === 'true'
          : field.type === 'number' || field.type === 'integer'
            ? Number(values[0])
            : values[0]
    }
    if (extra) {
      if (field.otherKey) content[field.otherKey] = extra
      else if (!field.choices.length) content[field.key] = extra
    }
  }
  return { action: 'accept', content }
}

export function agyDeclineFeedback(answer: ApprovalAnswer) {
  const feedback = answer.feedback?.trim()
  if (answer.decision !== 'decline' || !feedback) return null
  return `The user declined this tool call and said:\n${feedback}`
}

export function agyConfigOptions(response: unknown) {
  const options = fields(response).configOptions
  return Array.isArray(options) ? (options as Fields[]) : null
}

export function agyConfigValues(options: readonly Fields[], id: string) {
  const matches = options.filter((candidate) => candidate.id === id || candidate.category === id)
  const currents = new Set(matches.map((entry) => text(entry.currentValue) || null))
  const [current = null] = currents
  const conflicting = currents.size > 1
  const values = Array.isArray(matches[0]?.options) ? (matches[0].options as Fields[]) : []
  return {
    current: conflicting ? null : current,
    conflicting,
    values: values.flatMap((entry) =>
      Array.isArray(entry.options)
        ? (entry.options as Fields[]).map((inner) => text(inner.value))
        : [text(entry.value)],
    ),
  }
}

export function agyTier(response: unknown) {
  return text(fields(fields(fields(fields(response)._meta).antigravity).tier).name) || null
}

export function agyAppendsSystemPrompt(initialize: unknown) {
  return (
    fields(fields(fields(fields(initialize).agentCapabilities)._meta).antigravity).systemPrompt !== undefined &&
    fields(fields(fields(fields(fields(initialize).agentCapabilities)._meta).antigravity).systemPrompt).append === true
  )
}

export function agyTakesDirectories(initialize: unknown) {
  return 'additionalDirectories' in fields(fields(fields(initialize).agentCapabilities).sessionCapabilities)
}

export function agyErrorText(error: unknown) {
  const value = fields(error)
  const data = value.data
  const detail = typeof data === 'string' ? data : text(fields(data).message) || text(fields(data).details)
  const message = error instanceof Error ? error.message : text(value.message)
  return (
    [message, detail === message ? '' : detail].filter(Boolean).join(copyOf(antigravityMappingCopy).colon) ||
    String(error)
  )
}

export function agyNeedsLogin(error: unknown) {
  return fields(error).code === AGY_AUTH_REQUIRED
}

export const AGY_SERVICE = 'Antigravity'

export function agyFailure(error: unknown, loginHint: string): AgentFailure {
  if (agyNeedsLogin(error)) return failureOf(loginHint, { kind: 'auth', service: AGY_SERVICE, reason: loginHint })
  const exited = error instanceof ProcessExitedError ? 'exited' : null
  return failureOf(agyErrorText(error), { kind: exited, service: AGY_SERVICE })
}
