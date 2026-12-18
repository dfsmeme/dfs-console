import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  AGENT_LANGUAGE_HEADER,
  ambientLanguage,
  copyOf,
  decodeToolWrites,
  type Language,
  PLUGIN_PROJECT_HEADER,
  PLUGIN_TOKEN_HEADER,
  type PluginCard,
  pluginBase,
  TOOL_WRITES_HEADER,
  type ToolFileWrite,
  TURN_ID_HEADER,
  TURN_THREAD_HEADER,
  toolListedFor,
  windowPlugin,
} from '@dfs/contracts'
import { CONSOLE_MCP_NAME, type CreatedNotice, type ThreadItem } from '../../shared/api.ts'
import { agentToolsCopy } from '../copy/plugins/agent-tools.ts'
import { randomToken, sha256 } from '../hash.ts'
import { parseRemoteProjectId, REMOTE_MCP_NAME } from '../remote/bridge.ts'
import { watchToolMeta } from './created.ts'
import { isGlobal, type PluginHost, type PluginTarget } from './host.ts'
import { proxyHttp } from './proxy.ts'
import { filterToolsList, isToolsList, readBody } from './tool-audience.ts'
import { ToolSubjects, toolCallsIn } from './tool-subjects.ts'

export const AGENT_MCP_PREFIX = '/agent/mcp/'
const BEARER = /^Bearer\s+(\S+)\s*$/i

export interface AgentMcpServer {
  name: string
  url: string
  headers: Record<string, string>
}

export interface ToolGrant {
  threadId: string
  projectId: string
  language: Language
}

export class ToolTokens {
  readonly #grants = new Map<string, ToolGrant>()
  readonly #byThread = new Map<string, string>()

  issue(threadId: string, projectId: string, language: Language = 'zh') {
    const existing = this.#byThread.get(threadId)
    const grant = existing ? this.#grants.get(sha256(existing)) : undefined
    if (existing && grant?.projectId === projectId && grant.language === language) return existing
    if (existing) this.#grants.delete(sha256(existing))
    const token = randomToken(32)
    this.#grants.set(sha256(token), { threadId, projectId, language })
    this.#byThread.set(threadId, token)
    return token
  }

  resolve(token: string | undefined | null) {
    if (!token) return undefined
    return this.#grants.get(sha256(token))
  }
}

export function bearerToken(header: string | string[] | undefined) {
  const value = Array.isArray(header) ? header[0] : header
  return value ? BEARER.exec(value)?.[1] : undefined
}

export function parseAgentMcpPath(pathname: string) {
  if (!pathname.startsWith(AGENT_MCP_PREFIX)) return undefined
  const rest = pathname.slice(AGENT_MCP_PREFIX.length).replace(/\/$/, '')
  if (!rest || rest.includes('/')) return undefined
  try {
    return decodeURIComponent(rest)
  } catch {
    return undefined
  }
}

export function isAgentPath(pathname: string) {
  return pathname === '/agent' || pathname.startsWith('/agent/')
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  })
  res.end(text)
}

export const TOOL_TOKEN_REJECTED = (): string => copyOf(agentToolsCopy).badToken

export type TurnOf = (threadId: string) => string | null
export type AudiencesOf = (threadId: string) => ReadonlySet<string>

export interface CardNotice {
  projectId: string
  threadId: string
  turnId: string
  plugin: string
  card: PluginCard
}

export interface RemoteTools {
  handle(
    req: IncomingMessage,
    res: ServerResponse,
    threadId: string,
    projectId: string,
    language: Language,
  ): Promise<void>
}

export interface ConsoleTools {
  titles: ReadonlyMap<string, string>
  toolNames(threadId: string): ReadonlySet<string>
  handle(req: IncomingMessage, res: ServerResponse, threadId: string, language: Language): Promise<void>
}

export type ToolTitleFetch = (target: PluginTarget, path: string, projectId: string) => Promise<unknown>

async function listTools(target: PluginTarget, path: string, projectId: string) {
  const response = await fetch(`http://127.0.0.1:${target.port}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      [PLUGIN_TOKEN_HEADER]: target.token,
      [PLUGIN_PROJECT_HEADER]: projectId,
      [AGENT_LANGUAGE_HEADER]: ambientLanguage(),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    signal: AbortSignal.timeout(5000),
  })
  if (!response.ok) throw new Error(`tools/list ${response.status}`)
  return response.json()
}

export type ToolList =
  | { ok: true; tools: ReadonlySet<string>; writers?: ReadonlySet<string> }
  | { ok: false; error: string }

function listedTools(body: unknown, audiences: ReadonlySet<string>): ToolList | null {
  const response = body as { error?: unknown; result?: { tools?: unknown } } | null
  const entries = response?.result?.tools
  if (response?.error || !Array.isArray(entries)) return null
  const tools = new Set<string>()
  const writers = new Set<string>()
  for (const tool of entries) {
    if (typeof tool?.name !== 'string' || !toolListedFor(tool, audiences)) continue
    if (tools.has(tool.name)) return null
    tools.add(tool.name)
    if (tool.annotations?.readOnlyHint === false) writers.add(tool.name)
  }
  return { ok: true, tools, writers }
}

export function toolTitles(body: unknown) {
  const titles = new Map<string, string>()
  const tools = (body as { result?: { tools?: unknown } } | null)?.result?.tools
  if (!Array.isArray(tools)) return titles
  for (const tool of tools as { name?: unknown; title?: unknown; annotations?: { title?: unknown } }[]) {
    const title = typeof tool.title === 'string' ? tool.title : tool.annotations?.title
    if (typeof tool.name === 'string' && typeof title === 'string' && title.trim()) titles.set(tool.name, title.trim())
  }
  return titles
}

export interface AgentToolsOptions {
  origin: string | (() => string)
  host: PluginHost
  tokens?: ToolTokens
  turnOf?: TurnOf
  audiencesOf?: AudiencesOf
  onCreated?: (notice: CreatedNotice) => void
  onCard?: (notice: CardNotice) => void
  fetchTools?: ToolTitleFetch
}

export class AgentTools {
  readonly tokens: ToolTokens
  readonly #origin: () => string
  readonly #host: PluginHost
  readonly #fetchTools: ToolTitleFetch
  readonly #titles = new Map<string, Map<string, string>>()
  readonly #loading = new Set<string>()
  readonly #subjects = new ToolSubjects()
  readonly #broken = new Set<string>()
  turnOf: TurnOf | null
  audiencesOf: AudiencesOf | null
  onCreated: ((notice: CreatedNotice) => void) | null
  onCard: ((notice: CardNotice) => void) | null
  onToolCall?: (
    threadId: string,
    turnId: string,
    name: string,
    args: unknown,
  ) => Promise<((files: readonly ToolFileWrite[]) => Promise<void>) | null>
  console: ConsoleTools | null = null
  remote: RemoteTools | null = null

  constructor(options: AgentToolsOptions) {
    const origin = options.origin
    this.#origin = () => (typeof origin === 'string' ? origin : origin()).replace(/\/$/, '')
    this.#host = options.host
    this.tokens = options.tokens ?? new ToolTokens()
    this.turnOf = options.turnOf ?? null
    this.audiencesOf = options.audiencesOf ?? null
    this.onCreated = options.onCreated ?? null
    this.onCard = options.onCard ?? null
    this.#fetchTools = options.fetchTools ?? listTools
  }

  pluginOf(toolName: string) {
    const slash = toolName.indexOf('/')
    if (slash < 0) return null
    const id = toolName.slice(0, slash)
    const plugin = this.#toolPlugins().find((candidate) => candidate.manifest.id === id)
    return plugin ? { id, name: plugin.manifest.name } : null
  }

  forgetTitles() {
    this.#titles.clear()
  }

  toolTitle(name: string) {
    const slash = name.indexOf('/')
    if (slash < 0) return null
    const server = name.slice(0, slash)
    const titles = server === CONSOLE_MCP_NAME ? this.console?.titles : this.#titles.get(server)
    return titles?.get(name.slice(slash + 1)) ?? null
  }

  toolSubject(threadId: string, name: string, input: string) {
    return this.#subjects.find(threadId, name, input, this.turnOf?.(threadId))
  }

  passive(item: ThreadItem) {
    return item.type === 'tool' && this.console !== null && item.name.startsWith(`${CONSOLE_MCP_NAME}/`)
  }

  #loadTitles(pluginId: string, target: PluginTarget, path: string, projectId: string) {
    if (this.#titles.has(pluginId) || this.#loading.has(pluginId)) return
    this.#loading.add(pluginId)
    void this.#fetchTools(target, path, projectId)
      .then((body) => {
        const titles = toolTitles(body)
        if (titles.size) this.#titles.set(pluginId, titles)
      })
      .catch(() => {})
      .finally(() => this.#loading.delete(pluginId))
  }

  listFailed(threadId: string, server: string) {
    return this.#broken.has(JSON.stringify([threadId, server]))
  }

  #noteListing(threadId: string, server: string, ok: boolean) {
    const key = JSON.stringify([threadId, server])
    if (ok) this.#broken.delete(key)
    else this.#broken.add(key)
  }

  async toolsFor(
    threadId: string,
    projectId: string,
    servers: readonly string[],
    start: ReadonlySet<string> = new Set(servers),
  ) {
    const lists = new Map<string, ToolList>()
    const say = copyOf(agentToolsCopy)
    await Promise.all(
      [...new Set(servers)].map(async (server) => {
        if (server === CONSOLE_MCP_NAME && this.console) {
          lists.set(server, { ok: true, tools: this.console.toolNames(threadId) })
          return
        }
        const plugin = this.#toolPlugins().find((candidate) => candidate.manifest.id === server)
        if (!plugin?.manifest.mcp) {
          lists.set(server, { ok: false, error: say.noTools })
          return
        }
        const instanceProject = isGlobal(plugin) ? null : projectId
        if (!start.has(server) && !this.#host.acquire(instanceProject, server)) return
        try {
          const status = await this.#host.ensureStarted(instanceProject, server)
          const target = status?.state === 'running' ? this.#host.acquire(instanceProject, server) : undefined
          if (!target) {
            lists.set(server, { ok: false, error: say.notRunning(status?.reason ? say.reason(status.reason) : '') })
            return
          }
          const body = await this.#fetchTools(
            target,
            `${pluginBase(instanceProject, server)}${plugin.manifest.mcp}`,
            projectId,
          )
          const current = this.#host.acquire(instanceProject, server)
          const list =
            current?.token === target.token
              ? listedTools(body, this.audiencesOf?.(threadId) ?? new Set<string>())
              : null
          lists.set(server, list ?? { ok: false, error: say.noTools })
        } catch (error) {
          lists.set(server, { ok: false, error: say.startFailed((error as Error).message) })
        }
      }),
    )
    return lists
  }

  #toolPlugins() {
    return this.#host.plugins.filter((plugin) => plugin.manifest.mcp !== undefined)
  }

  serversFor(threadId: string, projectId: string, language: Language = 'zh'): AgentMcpServer[] {
    const names = [
      ...(this.console ? [CONSOLE_MCP_NAME] : []),
      ...this.#toolPlugins().map((plugin) => plugin.manifest.id),
    ]
    if (!names.length) return []
    const token = this.tokens.issue(threadId, projectId, language)
    return names.map((name) => ({
      name,
      url: `${this.#origin()}${AGENT_MCP_PREFIX}${encodeURIComponent(name)}`,
      headers: { Authorization: `Bearer ${token}` },
    }))
  }

  remoteServersFor(threadId: string, projectId: string, language: Language = 'zh'): AgentMcpServer[] {
    if (!this.remote) return []
    const token = this.tokens.issue(threadId, projectId, language)
    return [
      {
        name: REMOTE_MCP_NAME,
        url: `${this.#origin()}${AGENT_MCP_PREFIX}${REMOTE_MCP_NAME}`,
        headers: { Authorization: `Bearer ${token}` },
      },
    ]
  }

  async handle(req: IncomingMessage, res: ServerResponse, pathname: string) {
    const grant = this.tokens.resolve(bearerToken(req.headers.authorization))
    if (!grant) return sendJson(res, 401, { error: TOOL_TOKEN_REJECTED() })
    const pluginId = parseAgentMcpPath(pathname)
    if (parseRemoteProjectId(grant.projectId)) {
      if (pluginId !== REMOTE_MCP_NAME || !this.remote)
        return sendJson(res, 404, { error: copyOf(agentToolsCopy).noTools })
      return this.remote.handle(req, res, grant.threadId, grant.projectId, grant.language)
    }
    if (pluginId === CONSOLE_MCP_NAME && this.console)
      return this.console.handle(req, res, grant.threadId, grant.language)
    const plugin = this.#toolPlugins().find((candidate) => candidate.manifest.id === pluginId)
    if (!pluginId || !plugin?.manifest.mcp) return sendJson(res, 404, { error: copyOf(agentToolsCopy).noTools })
    const turnId = this.turnOf?.(grant.threadId) ?? null
    const instanceProject = isGlobal(plugin) ? null : grant.projectId
    let status: Awaited<ReturnType<PluginHost['ensureStarted']>>
    try {
      status = await this.#host.ensureStarted(instanceProject, pluginId)
    } catch (error) {
      this.#noteListing(grant.threadId, pluginId, false)
      return sendJson(res, 503, { error: copyOf(agentToolsCopy).startFailed((error as Error).message) })
    }
    const target = status?.state === 'running' ? this.#host.acquire(instanceProject, pluginId) : undefined
    if (!target) {
      this.#noteListing(grant.threadId, pluginId, false)
      return sendJson(res, 503, {
        error: copyOf(agentToolsCopy).notRunning(status?.reason ? copyOf(agentToolsCopy).reason(status.reason) : ''),
      })
    }
    const query = (req.url ?? '').includes('?') ? (req.url ?? '').slice((req.url ?? '').indexOf('?')) : ''
    const path = `${pluginBase(instanceProject, pluginId)}${plugin.manifest.mcp}`
    this.#loadTitles(pluginId, target, path, grant.projectId)
    const body = req.method === 'POST' ? await readBody(req) : undefined
    if (body === null) return sendJson(res, 413, { error: copyOf(agentToolsCopy).tooLarge })
    const listing = body !== undefined && isToolsList(body)
    const audiences = listing ? (this.audiencesOf?.(grant.threadId) ?? new Set<string>()) : null
    if (listing) this.#noteListing(grant.threadId, pluginId, false)
    const calls = toolCallsIn(body)
    const call = calls.length === 1 && body?.toString('utf8').trimStart().startsWith('{') ? calls[0] : null
    const complete =
      turnId && call && this.onToolCall
        ? await this.onToolCall(grant.threadId, turnId, `${pluginId}/${call.name}`, call.args)
        : null
    const receiptId = complete ? randomToken(16) : null
    proxyHttp(req, res, target, {
      path: `${path}${query}`,
      dropHeaders: audiences || receiptId ? ['authorization', 'accept-encoding'] : ['authorization'],
      ...(body ? { body } : {}),
      ...(audiences
        ? {
            rewrite: (text: string, type: string) => {
              this.#noteListing(grant.threadId, pluginId, true)
              return filterToolsList(text, type, audiences)
            },
          }
        : {}),
      setHeaders: {
        [PLUGIN_PROJECT_HEADER]: grant.projectId,
        [AGENT_LANGUAGE_HEADER]: grant.language,
        [TURN_THREAD_HEADER]: grant.threadId,
        ...(receiptId ? { [TOOL_WRITES_HEADER]: receiptId } : {}),
        ...(turnId ? { [TURN_ID_HEADER]: turnId } : {}),
      },
      onResponse: (response) => {
        if (!turnId && !calls.length) return
        const files = receiptId && decodeToolWrites(receiptId, response.headers[TOOL_WRITES_HEADER])
        return watchToolMeta(
          response,
          ({ targets, cards, subjects }) => {
            const { projectId, threadId } = grant
            for (const { id, subject } of subjects) {
              const call = calls.find((candidate) => candidate.id === id)
              if (call) this.#subjects.remember(threadId, `${pluginId}/${call.name}`, call.args, subject, turnId)
            }
            if (!turnId) return
            if (targets.length) this.onCreated?.({ projectId, threadId, turnId, targets })
            for (const card of cards)
              if (windowPlugin(card.window) === pluginId)
                this.onCard?.({ projectId, threadId, turnId, plugin: pluginId, card })
          },
          call && complete && files ? { id: call.id, complete: () => complete(files) } : undefined,
        )
      },
    })
  }
}
