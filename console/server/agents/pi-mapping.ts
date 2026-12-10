import { bothOf, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import type {
  ApprovalRequest,
  FileChange,
  ItemStatus,
  ModelOption,
  PermissionMode,
  Question,
  ThreadItem,
} from '../../shared/api.ts'
import { sortEfforts } from '../../shared/model-traits.ts'
import { piMappingCopy } from '../copy/agents/pi-mapping.ts'
import { type LocateEdit, lineDiff } from './claude-mapping.ts'
import { compareVersions } from './maintenance.ts'
import { type AgentImage, type ApprovalAnswer, clipOutput, compactJson } from './types.ts'

type Fields = Record<string, unknown>

export const PI_MIN_VERSION = '0.99.0'
export const PI_DEFAULT_MODEL = 'default'
export const PI_APPROVAL_TITLE = 'dfs-console:approval'
export const PI_TOOLS_ENV = 'DFS_PI_TOOLS'
export const PI_PERMISSION_ENV = 'DFS_PI_PERMISSION'

export type PiAuthType = 'api_key' | 'oauth'

export const PI_PERMISSION_MODES: Record<PermissionMode, 'supervised' | 'auto-accept-edits' | 'full-access'> = {
  supervised: 'supervised',
  'auto-accept-edits': 'auto-accept-edits',
  auto: 'supervised',
  'full-access': 'full-access',
}

export const PI_ACCOUNT_LOGINS = new Set(['google-gemini-cli', 'google-antigravity'])
export const PI_API_KEY_ONLY = new Set(['anthropic', 'github-copilot', 'kimi-coding', 'meta'])

const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
const OPT_IN_LEVELS = new Set(['xhigh', 'max'])

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function fields(value: unknown): Fields {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : {}
}

export function piVersionTooOld(version: string | null) {
  if (!version || !/\d+\.\d+\.\d+/.test(version)) return false
  return compareVersions(version, PI_MIN_VERSION) < 0
}

export function piEffort(level: string) {
  return level === 'off' ? 'none' : level
}

export function piThinkingLevel(effort: string) {
  return effort === 'none' ? 'off' : effort
}

export function piModelId(model: unknown) {
  const value = fields(model)
  const provider = text(value.provider)
  const id = text(value.id)
  return provider && id ? `${provider}/${id}` : null
}

export function piResolveModel(slug: string, reported: readonly unknown[]) {
  for (const model of reported) {
    if (piModelId(model) === slug) return { provider: text(fields(model).provider), modelId: text(fields(model).id) }
  }
  return null
}

export function piEfforts(model: unknown) {
  const value = fields(model)
  if (value.reasoning !== true) return []
  const map = fields(value.thinkingLevelMap)
  return sortEfforts(
    THINKING_LEVELS.filter((level) => {
      if (map[level] === null) return false
      return OPT_IN_LEVELS.has(level) ? map[level] !== undefined : true
    }).map(piEffort),
  )
}

export function piBlocked(provider: string, authType: PiAuthType | null) {
  if (PI_ACCOUNT_LOGINS.has(provider)) return true
  return PI_API_KEY_ONLY.has(provider) && authType !== 'api_key'
}

export interface PiCatalog {
  models: ModelOption[]
  defaultModel: string | null
  reported: Fields[]
  providers: string[]
  blocked: string[]
}

function modelOption(model: Fields, defaultEffort: string | null): ModelOption {
  const id = piModelId(model) as string
  const provider = text(model.provider)
  const efforts = piEfforts(model)
  return {
    id,
    name: `${text(model.name) || text(model.id)} · ${provider}`,
    description: provider,
    efforts,
    defaultEffort: defaultEffort && efforts.includes(defaultEffort) ? defaultEffort : null,
    fast: false,
    ultracode: false,
  }
}

export function piCatalog(
  available: unknown,
  state: unknown,
  auth: (provider: string) => PiAuthType | null,
): PiCatalog {
  const list = Array.isArray(fields(available).models) ? (fields(available).models as unknown[]) : []
  const reported: Fields[] = []
  const seen = new Set<string>()
  for (const raw of list) {
    const model = fields(raw)
    const id = piModelId(model)
    if (!id || seen.has(id)) continue
    seen.add(id)
    reported.push(model)
  }
  const blocked = [...new Set(reported.map((model) => text(model.provider)))].filter((provider) =>
    piBlocked(provider, auth(provider)),
  )
  const allowed = reported.filter((model) => !blocked.includes(text(model.provider)))
  const current = fields(fields(state).model)
  const currentId = piModelId(current)
  const currentLevel = text(fields(state).thinkingLevel)
  const currentEffort = currentLevel ? piEffort(currentLevel) : null
  const models = allowed.map((model) => modelOption(model, piModelId(model) === currentId ? currentEffort : null))
  const fallback = allowed.find((model) => piModelId(model) === currentId)
  const usableDefault = fallback && !blocked.includes(text(fallback.provider))
  const defaults: ModelOption[] = usableDefault
    ? [
        {
          ...modelOption(fallback, currentEffort),
          id: PI_DEFAULT_MODEL,
          name: copyOf(piMappingCopy).defaultModel(text(fallback.name) || text(fallback.id)),
          description: text(fallback.provider),
        },
      ]
    : []
  return {
    models: [...defaults, ...models],
    defaultModel: usableDefault ? PI_DEFAULT_MODEL : (models[0]?.id ?? null),
    reported: allowed,
    providers: [...new Set(allowed.map((model) => text(model.provider)))],
    blocked,
  }
}

export function piAuthType(stdout: string): PiAuthType | null {
  try {
    const parsed = fields(JSON.parse(stdout.trim()))
    return parsed.status === 'ready' && (parsed.authType === 'api_key' || parsed.authType === 'oauth')
      ? parsed.authType
      : null
  } catch {
    return null
  }
}

const RESERVED_WITH_VALUE = new Set(['--mode', '--session', '--session-id', '--fork', '--export'])
const RESERVED_FLAGS = new Set([
  '--no-session',
  '--continue',
  '-c',
  '--resume',
  '-r',
  '--print',
  '-p',
  '--help',
  '-h',
  '--version',
  '-v',
  '--list-models',
])

export function piLaunchArgs(tokens: readonly string[]) {
  const kept: string[] = []
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index] as string
    const flag = token.split('=')[0] as string
    if (RESERVED_WITH_VALUE.has(flag)) {
      if (!token.includes('=')) index++
      continue
    }
    if (RESERVED_FLAGS.has(flag)) continue
    kept.push(token)
  }
  return kept
}

export interface PiSessionLaunch {
  launchArgs: readonly string[]
  extension: string | null
  instructions: string | null
  skills: string | null
  session: { file: string; fork: boolean } | null
}

export function piSessionArgs(launch: PiSessionLaunch) {
  return [
    '--mode',
    'rpc',
    ...launch.launchArgs,
    ...(launch.instructions ? ['--append-system-prompt', launch.instructions] : []),
    ...(launch.skills ? ['--skill', launch.skills] : []),
    ...(launch.extension ? ['--extension', launch.extension] : []),
    ...(launch.session ? [launch.session.fork ? '--fork' : '--session', launch.session.file] : []),
  ]
}

export function piProbeArgs(launchArgs: readonly string[]) {
  return ['--mode', 'rpc', '--no-session', ...launchArgs, ...(launchArgs.includes('--offline') ? [] : ['--offline'])]
}

export function piToolsConfig(servers: readonly { name: string; url: string; headers: Record<string, string> }[]) {
  return JSON.stringify(
    Object.fromEntries(servers.map((server) => [server.name, { url: server.url, headers: server.headers }])),
  )
}

export function piMcpTool(name: string, servers: readonly string[]) {
  if (!name.startsWith('mcp__')) return null
  const sanitized = servers.map((server) => ({ server, prefix: `mcp__${server.replace(/[^A-Za-z0-9_]/g, '_')}__` }))
  const match = sanitized
    .sort((a, b) => b.prefix.length - a.prefix.length)
    .find(({ prefix }) => name.startsWith(prefix))
  return match ? { server: match.server, tool: name.slice(match.prefix.length) } : null
}

export function piPrompt(message: string, images: readonly AgentImage[] = []) {
  return {
    message,
    ...(images.length
      ? { images: images.map((image) => ({ type: 'image', data: image.data, mimeType: image.mimeType })) }
      : {}),
  }
}

export function piResultText(result: unknown) {
  const content = fields(result).content
  if (!Array.isArray(content)) return typeof result === 'string' ? result : ''
  return content
    .map((part) => (fields(part).type === 'text' ? text(fields(part).text) : ''))
    .filter(Boolean)
    .join('\n')
}

function commandExit(result: unknown, isError: boolean) {
  const code = fields(fields(result).structuredContent).exit_code
  if (typeof code === 'number') return code
  const match = /Command exited with code (\d+)\s*$/.exec(piResultText(result))
  if (match) return Number(match[1])
  return isError ? null : 0
}

function commandOutput(result: unknown) {
  const structured = fields(fields(result).structuredContent)
  const output = typeof structured.output === 'string' ? structured.output : piResultText(result)
  return clipOutput(output.replace(/\n*Command exited with code \d+\s*$/, ''))
}

function editList(args: Fields): Fields[] {
  let edits: unknown = args.edits
  if (typeof edits === 'string') {
    try {
      edits = JSON.parse(edits)
    } catch {
      edits = []
    }
  }
  if (Array.isArray(edits)) return edits.map(fields)
  if (edits && typeof edits === 'object') return [fields(edits)]
  if (typeof args.oldText === 'string') return [{ oldText: args.oldText, newText: args.newText }]
  return []
}

export function piFileChanges(toolName: string, args: Fields, locate: LocateEdit | null): FileChange[] {
  const path = text(args.path)
  if (toolName === 'write') return [{ path, kind: 'update', diff: lineDiff('', text(args.content), locate ? 1 : null) }]
  const diff = editList(args)
    .map((edit) => {
      const before = text(edit.oldText)
      return lineDiff(before, text(edit.newText), before && locate ? locate(path, before) : null)
    })
    .join('\n')
  return [{ path, kind: 'update', diff: diff || null }]
}

const READ_TOOLS = new Set(['read', 'grep', 'find', 'ls'])

function readTarget(toolName: string, args: Fields) {
  if (toolName === 'grep' || toolName === 'find') {
    return [text(args.pattern), text(args.path) || text(args.glob)].filter(Boolean).join(' · ')
  }
  return text(args.path) || compactJson(args)
}

export interface PiToolCall {
  name: string
  args: Fields
  changes: FileChange[] | null
}

export function piToolItem(
  call: PiToolCall,
  status: ItemStatus,
  result: unknown,
  isError: boolean,
  servers: readonly string[],
): ThreadItem {
  const { name, args } = call
  const done = status !== 'running'
  if (name === 'bash') {
    return {
      type: 'command',
      command: text(args.command),
      output: done ? commandOutput(result) : '',
      exitCode: done ? commandExit(result, isError) : null,
      status,
    }
  }
  if (name === 'edit' || name === 'write') {
    return {
      type: 'file_change',
      changes: call.changes ?? piFileChanges(name, args, null),
      status,
      ...(status === 'failed' && piResultText(result) ? { error: clipOutput(piResultText(result)) } : {}),
    }
  }
  if (READ_TOOLS.has(name)) return { type: 'file_read', tool: name, target: readTarget(name, args), status }
  const mcp = piMcpTool(name, servers)
  return {
    type: 'tool',
    name: mcp ? `${mcp.server}/${mcp.tool}` : name,
    input: compactJson(args),
    output: done ? clipOutput(piResultText(result)) : '',
    status,
  }
}

export interface PiApprovalPayload {
  toolCallId: string
  toolName: string
  input: Fields
  cwd: string | null
}

export function piApprovalPayload(request: Fields): PiApprovalPayload | null {
  if (request.method !== 'input' || request.title !== PI_APPROVAL_TITLE) return null
  try {
    const parsed = fields(JSON.parse(text(request.placeholder)))
    const toolName = text(parsed.toolName)
    if (!toolName) return null
    return {
      toolCallId: text(parsed.toolCallId),
      toolName,
      input: fields(parsed.input),
      cwd: text(parsed.cwd) || null,
    }
  } catch {
    return null
  }
}

export function piApprovalRequest(
  payload: PiApprovalPayload,
  servers: readonly string[],
  locate: LocateEdit | null,
): ApprovalRequest {
  const { toolName, input } = payload
  if (toolName === 'bash') return { kind: 'command', command: text(input.command), cwd: payload.cwd, reason: null }
  if (toolName === 'edit' || toolName === 'write') {
    return { kind: 'file_change', changes: piFileChanges(toolName, input, locate), reason: null }
  }
  const mcp = piMcpTool(toolName, servers)
  return {
    kind: 'tool',
    name: mcp ? `${mcp.server}/${mcp.tool}` : toolName,
    input: compactJson(input),
    reason: null,
  }
}

export function piApprovalValue(answer: ApprovalAnswer) {
  const feedback = answer.feedback?.trim() || null
  return JSON.stringify({ decision: answer.decision, ...(feedback ? { feedback } : {}) })
}

export const PI_DIALOGS = new Set(['select', 'confirm', 'input', 'editor'])

export function piDialogQuestion(request: Fields): Question | null {
  const method = text(request.method)
  if (!PI_DIALOGS.has(method)) return null
  const title = text(request.title) || copyOf(piMappingCopy).extensionQuestion
  const detail = text(request.message) || text(request.placeholder) || text(request.prefill)
  const question = detail && method === 'confirm' ? `${title}\n${detail}` : title
  if (method === 'select') {
    const options = Array.isArray(request.options) ? request.options.map((option) => text(option)) : []
    return {
      header: '',
      question,
      options: options.filter(Boolean).map((label) => ({ label, description: '' })),
      multiSelect: false,
    }
  }
  if (method === 'confirm') {
    return {
      header: '',
      question,
      options: [
        { label: copyOf(piMappingCopy).yes, description: '' },
        { label: copyOf(piMappingCopy).no, description: '' },
      ],
      multiSelect: false,
    }
  }
  return { header: '', question, options: [], multiSelect: false }
}

export function piDialogResponse(request: Fields, answer: ApprovalAnswer): Fields {
  const id = text(request.id)
  const given = answer.decision === 'accept' ? answer.answers?.[0] : undefined
  if (!given) return { type: 'extension_ui_response', id, cancelled: true }
  const method = text(request.method)
  const written = [given.other, given.note].filter((part): part is string => Boolean(part?.trim())).join('\n')
  if (method === 'confirm') {
    const picked = given.picked[0]
    if (!picked) return { type: 'extension_ui_response', id, cancelled: true }
    return { type: 'extension_ui_response', id, confirmed: picked === copyOf(piMappingCopy).yes }
  }
  if (method === 'select') {
    const picked = given.picked[0] ?? (written || undefined)
    return picked === undefined
      ? { type: 'extension_ui_response', id, cancelled: true }
      : { type: 'extension_ui_response', id, value: picked }
  }
  const value = written || given.picked[0] || ''
  return { type: 'extension_ui_response', id, value }
}

const SECRET_LIKE = [/\S*\*{3,}\S*/g, /(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{16,}/g]

export function piScrub(text: string) {
  return SECRET_LIKE.reduce((current, pattern) => current.replace(pattern, '…'), text)
}

export function piErrorText(error: unknown) {
  if (error instanceof Error) return piScrub(error.message)
  return piScrub(typeof error === 'string' ? error : compactJson(error))
}

const PI_ERROR_CODES: Record<string, LocalizedText> = {
  invalid_api_key: bothOf(piMappingCopy, 'badKey'),
  insufficient_quota: bothOf(piMappingCopy, 'quota'),
  rate_limit_exceeded: bothOf(piMappingCopy, 'rateLimited'),
  model_not_found: bothOf(piMappingCopy, 'noModel'),
  context_length_exceeded: bothOf(piMappingCopy, 'tooLong'),
}

function piStatusReason(status: number) {
  if (status === 401) return copyOf(piMappingCopy).badKeyOrLogin
  if (status === 403) return copyOf(piMappingCopy).forbidden
  if (status === 404) return copyOf(piMappingCopy).notFound
  if (status === 408) return copyOf(piMappingCopy).timeout
  if (status === 413) return copyOf(piMappingCopy).tooLongShort
  if (status === 429) return copyOf(piMappingCopy).limited
  if (status >= 500) return copyOf(piMappingCopy).serverError
  return copyOf(piMappingCopy).refused
}

export function piModelError(errorMessage: string, provider: string) {
  const who = provider ? copyOf(piMappingCopy).vendorNamed(provider) : copyOf(piMappingCopy).vendor
  const status = /^([45]\d\d)\b|\(([45]\d\d)\)|\bstatus(?: code)?:? ?([45]\d\d)\b/i.exec(errorMessage)
  const code = /"(?:code|type)"\s*:\s*"([a-z_]{3,40})"/.exec(errorMessage)?.[1] ?? null
  if (status) {
    const value = Number(status[1] ?? status[2] ?? status[3])
    const reason = (code && PI_ERROR_CODES[code]) || piStatusReason(value)
    return copyOf(piMappingCopy).returned(who, value, localized(reason), code ? copyOf(piMappingCopy).code(code) : '')
  }
  const plain = errorMessage.trim()
  if (plain && plain.length <= 300 && !plain.includes('{') && piScrub(plain) === plain)
    return copyOf(piMappingCopy).failedWith(who, plain)
  return copyOf(piMappingCopy).failedCode(who, code ? copyOf(piMappingCopy).code(code) : '')
}
