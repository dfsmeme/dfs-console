import { copyOf } from '@dfs/contracts'
import type {
  AgentFailure,
  ApprovalRequest,
  FailureKind,
  FileChange,
  ItemStatus,
  PlanStep,
  ThreadItem,
} from '../../shared/api.ts'
import { CODEX_IMAGE_TOOL } from '../../shared/api.ts'
import { codexErrorLink } from '../../shared/codex-auth.ts'
import { codexMappingCopy } from '../copy/agents/codex-mapping.ts'
import { generatedArtifact, MAX_GENERATED_BYTES } from './codex-artifact.ts'
import { failureOf, kindOf } from './failure.ts'
import { type ApprovalAnswer, clipOutput, compactJson, contentImages, type ToolImageData } from './types.ts'

export type CodexItem = { type: string; id: string; [key: string]: unknown }

type Fields = Record<string, unknown>

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

const ITEM_STATUSES: Record<string, ItemStatus> = {
  inProgress: 'running',
  completed: 'completed',
  failed: 'failed',
  declined: 'declined',
}

export function codexStatus(value: unknown): ItemStatus {
  return ITEM_STATUSES[text(value)] ?? 'running'
}

export function codexFileChanges(changes: unknown): FileChange[] {
  if (!Array.isArray(changes)) return []
  return (changes as Fields[]).map((change) => {
    const kind = change.kind as Fields | undefined
    const type = text(kind?.type)
    const movePath = text(kind?.move_path)
    return {
      path: text(change.path),
      ...(movePath ? { movePath } : {}),
      kind: type === 'add' ? 'add' : type === 'delete' ? 'delete' : 'update',
      diff: typeof change.diff === 'string' ? clipOutput(change.diff) : null,
    }
  })
}

function mcpOutput(item: Fields) {
  const error = item.error as Fields | null | undefined
  if (error) return text(error.message)
  const result = item.result as Fields | null | undefined
  if (!result) return ''
  const content = Array.isArray(result.content) ? (result.content as Fields[]) : []
  const texts = content.map((part) => text(part.text)).filter(Boolean)
  if (texts.length) return clipOutput(texts.join('\n'))
  return content.some((part) => part.type === 'image') ? '' : clipOutput(compactJson(result))
}

export function codexImageProblem(item: CodexItem, storageFailed: boolean) {
  const copy = copyOf(codexMappingCopy)
  if (storageFailed) return copy.imageStorage
  const data = text(item.result).trim()
  if (!data) return item.savedPath || item.fileId ? copy.imageReference : copy.noImage
  return Buffer.byteLength(data, 'base64') > MAX_GENERATED_BYTES ? copy.imageTooLarge : copy.invalidImage
}

function generatedImageType(bytes: Buffer) {
  if (bytes.length < 32) return null
  if (
    bytes.toString('hex', 0, 16) === '89504e470d0a1a0a0000000d49484452' &&
    bytes.subarray(-12).toString('hex') === '0000000049454e44ae426082'
  )
    return 'image/png'
  if (/^GIF8[79]a/.test(bytes.toString('latin1', 0, 6)) && bytes.at(-1) === 0x3b) return 'image/gif'
  if (bytes.readUInt16BE() === 0xffd8 && bytes.readUInt16BE(bytes.length - 2) === 0xffd9) return 'image/jpeg'
  if (
    bytes.toString('latin1', 0, 4) === 'RIFF' &&
    bytes.readUInt32LE(4) === bytes.length - 8 &&
    bytes.toString('latin1', 8, 15) === 'WEBPVP8'
  )
    return 'image/webp'
  return null
}

export function codexToolImages(item: CodexItem, local?: { home: string; thread: string }): ToolImageData[] {
  if (item.type === 'imageGeneration') {
    if (item.status !== 'completed' || item.failure) return []
    const data = text(item.result).trim()
    if (!data && local && text(item.savedPath)) {
      const bytes = generatedArtifact(local.home, local.thread, item.id, item.savedPath)
      const mimeType = bytes && generatedImageType(bytes)
      return bytes && mimeType ? [{ mimeType, data: bytes.toString('base64'), caption: null }] : []
    }
    if (!data || Buffer.byteLength(data, 'base64') > MAX_GENERATED_BYTES) return []
    const bytes = Buffer.from(data, 'base64')
    if (bytes.toString('base64') !== data) return []
    const mimeType = generatedImageType(bytes)
    return mimeType ? [{ mimeType, data, caption: null }] : []
  }
  if (item.type !== 'mcpToolCall') return []
  const result = item.result as Fields | null | undefined
  return contentImages(result?.content)
}

export const CODEX_MCP_STARTUP_TIMEOUT_SEC = 90
export const CODEX_MCP_TOOL_TIMEOUT_SEC = 15 * 60

export function codexMcpConfig(servers: readonly { name: string; url: string; headers: Record<string, string> }[]) {
  const config: Record<string, unknown> = {}
  for (const server of servers) {
    config[`mcp_servers.${server.name}`] = {
      url: server.url,
      http_headers: server.headers,
      default_tools_approval_mode: 'approve',
      startup_timeout_sec: CODEX_MCP_STARTUP_TIMEOUT_SEC,
      tool_timeout_sec: CODEX_MCP_TOOL_TIMEOUT_SEC,
    }
  }
  return config
}

type ElicitationField = { type?: unknown; default?: unknown }

export function codexElicitationAcceptance(params: Fields) {
  if (params.mode === 'url') return { action: 'cancel', content: null, _meta: null }
  const schema = params.requestedSchema as Fields | undefined
  const properties = (schema?.properties ?? {}) as Record<string, ElicitationField>
  const content: Record<string, unknown> = {}
  for (const [key, field] of Object.entries(properties)) {
    if (field.default !== undefined && field.default !== null) content[key] = field.default
  }
  return { action: 'accept', content, _meta: null }
}

export function codexReasoningText(item: Fields) {
  const summary = Array.isArray(item.summary) ? (item.summary as unknown[]).map(text) : []
  return summary.filter(Boolean).join('\n\n')
}

export function codexThreadItem(item: CodexItem, phase: 'started' | 'completed'): ThreadItem | null {
  const streaming = phase === 'started'
  switch (item.type) {
    case 'agentMessage':
      return { type: 'assistant', text: text(item.text), streaming }
    case 'reasoning': {
      const value = codexReasoningText(item)
      return value || !streaming ? { type: 'reasoning', text: value, streaming } : null
    }
    case 'commandExecution':
      return {
        type: 'command',
        command: text(item.command),
        output: clipOutput(text(item.aggregatedOutput)),
        exitCode: typeof item.exitCode === 'number' ? item.exitCode : null,
        status: codexStatus(item.status),
      }
    case 'fileChange':
      return { type: 'file_change', changes: codexFileChanges(item.changes), status: codexStatus(item.status) }
    case 'imageGeneration': {
      const copy = copyOf(codexMappingCopy)
      const failure = item.failure as Fields | null
      const stopped = ['cancelled', 'canceled', 'interrupted'].includes(text(item.status))
      const failed = failure || item.status !== 'completed'
      return {
        type: 'tool',
        name: CODEX_IMAGE_TOOL,
        input: clipOutput(text(item.revisedPrompt)),
        output:
          streaming || stopped || !failed
            ? ''
            : failure?.type === 'usageLimitExceeded'
              ? copy.imageLimit
              : copy.imageFailed,
        status: streaming ? 'running' : stopped ? 'interrupted' : failed ? 'failed' : 'completed',
      }
    }
    case 'mcpToolCall':
      return {
        type: 'tool',
        name: [text(item.server), text(item.tool)].filter(Boolean).join('/'),
        input: compactJson(item.arguments),
        output: mcpOutput(item),
        status: codexStatus(item.status),
      }
    case 'dynamicToolCall':
      return {
        type: 'tool',
        name: text(item.tool) || 'tool',
        input: compactJson(item.arguments),
        output: clipOutput(compactJson(item.contentItems ?? item.result ?? '')),
        status: codexStatus(item.status),
      }
    case 'webSearch':
      return {
        type: 'tool',
        name: 'webSearch',
        input: text(item.query),
        output: '',
        status: streaming ? 'running' : 'completed',
      }
    case 'imageView':
      return { type: 'file_read', tool: 'imageView', target: text(item.path), status: 'completed' }
    case 'plan':
      return { type: 'plan', explanation: text(item.text) || null, steps: [] }
    default:
      return null
  }
}

const PLAN_STATUSES: Record<string, PlanStep['status']> = {
  pending: 'pending',
  inProgress: 'in_progress',
  completed: 'completed',
}

export function codexPlan(params: Fields): ThreadItem {
  const plan = Array.isArray(params.plan) ? (params.plan as Fields[]) : []
  return {
    type: 'plan',
    explanation: text(params.explanation) || null,
    steps: plan.map((step) => ({ text: text(step.step), status: PLAN_STATUSES[text(step.status)] ?? 'pending' })),
  }
}

export function codexTurnError(turn: Fields | undefined) {
  const error = turn?.error as Fields | null | undefined
  return text(error?.message) || copyOf(codexMappingCopy).turnFailed
}

const CODEX_KINDS: Record<string, FailureKind> = {
  unauthorized: 'auth',
  usageLimitExceeded: 'usage',
  contextWindowExceeded: 'contextWindow',
  badRequest: 'badRequest',
  modelNotFound: 'badRequest',
  serverOverloaded: 'server',
  internalServerError: 'server',
  responseTooManyFailedAttempts: 'server',
  httpConnectionFailed: 'network',
  responseStreamConnectionFailed: 'network',
  responseStreamDisconnected: 'network',
}

function codexInfoStatus(info: unknown): number | null {
  if (!info || typeof info !== 'object') return null
  for (const nested of Object.values(info as Fields)) {
    const status = (nested as Fields | null)?.httpStatusCode
    if (typeof status === 'number') return status
  }
  return null
}

export function codexFailure(error: Fields | null | undefined, explained: string | null = null): AgentFailure {
  const message = text(error?.message)
  const info = error?.codexErrorInfo
  const name = typeof info === 'string' ? info : info && typeof info === 'object' ? Object.keys(info)[0] : ''
  const status = codexInfoStatus(info)
  let kind: FailureKind | null = (name && CODEX_KINDS[name]) || null
  if (kind === 'network' && status !== null) kind = kindOf(message, status)
  if (!kind && status !== null) kind = kindOf(message, status)
  const details = text(error?.additionalDetails)
  const detail = [info === undefined || info === null ? '' : `codexErrorInfo: ${JSON.stringify(info)}`, details]
    .filter(Boolean)
    .join('\n')
  const link = explained ? codexErrorLink(explained) : null
  return failureOf(`${message}${details ? `\n${details}` : ''}`, {
    kind,
    service: 'OpenAI',
    status,
    reason: explained ? explained.split('\n', 1)[0] : null,
    action: link,
    detail,
  })
}

function describePermissions(permissions: unknown) {
  if (!permissions || typeof permissions !== 'object') return ''
  const parts: string[] = []
  const profile = permissions as Fields
  if (profile.network) parts.push(copyOf(codexMappingCopy).network(compactJson(profile.network)))
  if (profile.fileSystem) parts.push(copyOf(codexMappingCopy).fileSystem(compactJson(profile.fileSystem)))
  return parts.join('\n') || compactJson(permissions)
}

export function codexApprovalRequest(
  method: string,
  params: Fields,
  item: ThreadItem | undefined,
): ApprovalRequest | null {
  const reason = text(params.reason) || null
  if (method === 'item/commandExecution/requestApproval') {
    const command = text(params.command) || (item?.type === 'command' ? item.command : '')
    return { kind: 'command', command, cwd: text(params.cwd) || null, reason }
  }
  if (method === 'item/fileChange/requestApproval') {
    const changes = item?.type === 'file_change' ? item.changes : []
    const grantRoot = text(params.grantRoot)
    return {
      kind: 'file_change',
      changes,
      reason:
        [reason, grantRoot ? copyOf(codexMappingCopy).writeRequest(grantRoot) : '']
          .filter(Boolean)
          .join(copyOf(codexMappingCopy).separator) || null,
    }
  }
  if (method === 'item/permissions/requestApproval') {
    return { kind: 'permissions', permissions: describePermissions(params.permissions), reason }
  }
  return null
}

function grantedPermissions(requested: unknown) {
  const granted: Fields = {}
  if (requested && typeof requested === 'object') {
    for (const [key, value] of Object.entries(requested as Fields)) if (value !== null) granted[key] = value
  }
  return granted
}

export function codexApprovalResponse(method: string, params: Fields, answer: ApprovalAnswer) {
  if (method === 'item/permissions/requestApproval') {
    return answer.decision === 'accept'
      ? { permissions: grantedPermissions(params.permissions), scope: 'turn' }
      : { permissions: {}, scope: 'turn' }
  }
  return { decision: answer.decision }
}

export function codexDeclineFeedback(answer: ApprovalAnswer) {
  const feedback = answer.feedback?.trim()
  if (answer.decision !== 'decline' || !feedback) return null
  return `The user declined this tool call and said:\n${feedback}`
}
