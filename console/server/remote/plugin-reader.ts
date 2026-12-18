import {
  AGENT_LANGUAGE_HEADER,
  ambientLanguage,
  copyOf,
  PLUGIN_PROJECT_HEADER,
  PLUGIN_TOKEN_HEADER,
  pluginBase,
  REMOTE_ADOPTION_HEADER,
  REMOTE_MACHINE_HEADER,
  REMOTE_READ_TIMEOUT_MS,
  type RemotePluginRead,
  type RemoteRenderAction,
  TURN_ID_HEADER,
  TURN_THREAD_HEADER,
} from '@dfs/contracts'
import type { RemoteScope } from '../../shared/api.ts'
import { remoteCopy } from '../copy/remote.ts'
import { isGlobal, type PluginHost } from '../plugins/host.ts'
import { RemoteError } from './files.ts'

export const REMOTE_READ_PLUGINS = ['storyboard', 'shotlist', 'editor'] as const

const TOOL_SCOPES: Record<string, RemoteScope> = {
  'shotlist/look_at_keyframes': 'check',
  'editor/check_video': 'check',
  'editor/grab_frames': 'check',
  'editor/render': 'render',
  'editor/render_status': 'render',
  'editor/cancel_render': 'render',
}

export const REMOTE_RENDER_STATUS = 'editor/render_status'
export const REMOTE_CANCEL_RENDER = 'editor/cancel_render'
export const REMOTE_STATUS_WAIT_SECONDS = 15

export interface RemoteToolInfo {
  name: string
  title: string | null
  description: string
  inputSchema: unknown
  readOnly: boolean
  scope: RemoteScope
}

export interface PluginTurn {
  thread: string
  turn: string
  machine?: string
  adoption?: string
}

export interface PluginReader {
  tools(projectId: string, pluginId: string, scopes: readonly RemoteScope[]): Promise<RemoteToolInfo[]>
  tool(projectId: string, pluginId: string, tool: string, scopes: readonly RemoteScope[]): Promise<RemoteToolInfo>
  call(
    projectId: string,
    pluginId: string,
    tool: string,
    args: Record<string, unknown>,
    turn?: PluginTurn | null,
    recheck?: () => void,
    verify?: () => Promise<void>,
  ): Promise<unknown>
}

type Rpc = (
  projectId: string,
  pluginId: string,
  method: string,
  params: unknown,
  turn?: PluginTurn | null,
  recheck?: () => void,
  verify?: () => Promise<void>,
) => Promise<unknown>

const say = () => copyOf(remoteCopy)

export function fixedToolScope(pluginId: string, tool: string): RemoteScope | null {
  return TOOL_SCOPES[`${pluginId}/${tool}`] ?? null
}

export function toolScope(pluginId: string, tool: { name: string; annotations?: { readOnlyHint?: unknown } }) {
  return TOOL_SCOPES[`${pluginId}/${tool.name}`] ?? (tool.annotations?.readOnlyHint === true ? 'read' : 'edit')
}

function parseRpcText(text: string, type: string) {
  if (type.includes('text/event-stream')) {
    const data = text
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .pop()
    return data ? JSON.parse(data) : null
  }
  return JSON.parse(text)
}

export function hostRpc(host: PluginHost): Rpc {
  return async (projectId, pluginId, method, params, turn, recheck, verify) => {
    const plugin = host.plugins.find((candidate) => candidate.manifest.id === pluginId)
    if (!plugin?.manifest.mcp) throw new RemoteError('plugin-not-running', say().pluginNotRunning(pluginId))
    const status = await host.ensureStarted(projectId, pluginId)
    if (verify) await verify()
    recheck?.()
    const target = status?.state === 'running' ? host.acquire(projectId, pluginId) : undefined
    if (!target) throw new RemoteError('plugin-not-running', say().pluginNotRunning(pluginId))
    const response = await fetch(
      `http://127.0.0.1:${target.port}${pluginBase(projectId, pluginId)}${plugin.manifest.mcp}`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          [PLUGIN_TOKEN_HEADER]: target.token,
          [PLUGIN_PROJECT_HEADER]: projectId,
          [AGENT_LANGUAGE_HEADER]: ambientLanguage(),
          ...(turn ? { [TURN_THREAD_HEADER]: turn.thread, ...(turn.turn ? { [TURN_ID_HEADER]: turn.turn } : {}) } : {}),
          ...(turn?.adoption ? { [REMOTE_ADOPTION_HEADER]: turn.adoption } : {}),
          ...(turn?.machine ? { [REMOTE_MACHINE_HEADER]: encodeURIComponent(turn.machine) } : {}),
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(25_000),
      },
    )
    const text = await response.text()
    if (!response.ok)
      throw new RemoteError('plugin-failed', say().pluginFailed(`${response.status} ${text.slice(0, 200)}`))
    const body = parseRpcText(text, response.headers.get('content-type') ?? '') as {
      result?: unknown
      error?: { message?: string }
    } | null
    if (!body || body.error)
      throw new RemoteError('plugin-failed', say().pluginFailed(body?.error?.message ?? text.slice(0, 200)))
    return body.result
  }
}

export interface RendersPageCall {
  action: RemoteRenderAction
  request?: unknown
  id?: string
  engine?: string
  dir?: string
}

export type RendersPage = (
  projectId: string,
  call: RendersPageCall,
  turn: PluginTurn,
  recheck?: () => void,
) => Promise<unknown>

const RENDER_ID = /^rnd_[a-z0-9]+$/

export function hostRendersPage(host: Pick<PluginHost, 'plugins' | 'ensureStarted' | 'acquire'>): RendersPage {
  const editor = async (
    projectId: string,
    path: string,
    turn: PluginTurn & { recheck?: () => void },
    init: RequestInit = {},
  ) => {
    const status = await host.ensureStarted(projectId, 'editor')
    turn?.recheck?.()
    const target = status?.state === 'running' ? host.acquire(projectId, 'editor') : undefined
    if (!target) throw new RemoteError('plugin-not-running', say().pluginNotRunning('editor'))
    const response = await fetch(`http://127.0.0.1:${target.port}${pluginBase(projectId, 'editor')}${path.slice(1)}`, {
      ...init,
      headers: {
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        [PLUGIN_TOKEN_HEADER]: target.token,
        [PLUGIN_PROJECT_HEADER]: projectId,
        [AGENT_LANGUAGE_HEADER]: ambientLanguage(),
        [TURN_THREAD_HEADER]: turn.thread,
        ...(turn.machine ? { [REMOTE_MACHINE_HEADER]: encodeURIComponent(turn.machine) } : {}),
      },
      signal: AbortSignal.timeout(25_000),
    })
    if (response.status >= 500)
      throw new RemoteError(
        'plugin-failed',
        say().pluginFailed(`${response.status} ${(await response.text()).slice(0, 200)}`),
      )
    return response
  }
  const json = async (response: Response) => {
    const body = await response.json().catch(() => null)
    if (body === null) throw new RemoteError('plugin-failed', say().pluginFailed(String(response.status)))
    return body as unknown
  }
  const renderId = (id: string | undefined) => {
    if (!id || !RENDER_ID.test(id)) throw new RemoteError('bad-args', say().badArgs)
    return id
  }
  return async (projectId, call, thread, recheck) => {
    const turn = { ...thread, recheck }
    switch (call.action) {
      case 'state': {
        const [renders, engines] = await Promise.all([
          editor(projectId, '/api/renders', turn).then(json),
          editor(projectId, '/api/engines', turn)
            .then(json)
            .catch(() => null),
        ])
        return { renders, engines }
      }
      case 'start':
        return json(
          await editor(projectId, '/api/renders', turn, { method: 'POST', body: JSON.stringify(call.request ?? null) }),
        )
      case 'cancel':
        return json(await editor(projectId, '/api/renders/cancel', turn, { method: 'POST' }))
      case 'compositions': {
        const query = new URLSearchParams({ engine: call.engine ?? '', dir: call.dir ?? '' })
        return json(await editor(projectId, `/api/renders/compositions?${query}`, turn))
      }
      case 'log': {
        const response = await editor(projectId, `/api/renders/${renderId(call.id)}/log`, turn)
        return response.status === 200 ? (await response.text()).slice(-200_000) : null
      }
      case 'thumbnail': {
        const response = await editor(projectId, `/api/renders/${renderId(call.id)}/thumbnail`, turn)
        return response.status === 200 ? Buffer.from(await response.arrayBuffer()).toString('base64') : null
      }
    }
  }
}

type GlobalHost = Pick<PluginHost, 'plugins' | 'ensureStarted' | 'acquire'>

export function hostRemoteRead(host: GlobalHost) {
  return async (pluginId: string, body: RemotePluginRead) => {
    const plugin = host.plugins.find((candidate) => candidate.manifest.id === pluginId)
    const path = plugin?.manifest.remoteRead
    if (!plugin || !path || !isGlobal(plugin))
      throw new RemoteError('plugin-not-readable', say().pluginNotReadable(pluginId))
    const status = await host.ensureStarted(null, pluginId).catch(() => undefined)
    const target = status?.state === 'running' ? host.acquire(null, pluginId) : undefined
    if (!target) throw new RemoteError('plugin-not-running', say().pluginNotRunning(pluginId))
    const response = await fetch(`http://127.0.0.1:${target.port}${pluginBase(null, pluginId)}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [PLUGIN_TOKEN_HEADER]: target.token,
        [AGENT_LANGUAGE_HEADER]: ambientLanguage(),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REMOTE_READ_TIMEOUT_MS),
    })
    const reply = (await response.json().catch(() => null)) as { error?: unknown } | null
    if (!response.ok)
      throw new RemoteError(
        'plugin-failed',
        say().pluginFailed(typeof reply?.error === 'string' ? reply.error : String(response.status)),
      )
    return reply
  }
}

export function pluginReader(rpc: Rpc): PluginReader {
  const listed = async (projectId: string, pluginId: string, scopes: readonly RemoteScope[]) => {
    if (!(REMOTE_READ_PLUGINS as readonly string[]).includes(pluginId))
      throw new RemoteError('plugin-not-readable', say().pluginNotReadable(pluginId))
    const result = (await rpc(projectId, pluginId, 'tools/list', {})) as { tools?: unknown[] } | null
    const tools = (result?.tools ?? []).filter((tool) => typeof (tool as { name?: unknown }).name === 'string') as {
      name: string
      title?: string
      description?: string
      inputSchema?: unknown
      annotations?: { title?: string; readOnlyHint?: boolean }
    }[]
    return tools
      .map((tool) => ({
        name: tool.name,
        title: tool.title ?? tool.annotations?.title ?? null,
        description: tool.description ?? '',
        inputSchema: tool.inputSchema ?? { type: 'object' },
        readOnly: tool.annotations?.readOnlyHint === true,
        scope: toolScope(pluginId, tool),
      }))
      .filter((tool) => scopes.includes(tool.scope))
  }
  return {
    tools: listed,
    async tool(projectId, pluginId, tool, scopes) {
      const found = (await listed(projectId, pluginId, scopes)).find((candidate) => candidate.name === tool)
      if (!found) throw new RemoteError('plugin-tool', say().pluginTool(pluginId, tool))
      return found
    },
    call(projectId, pluginId, tool, args, turn, recheck, verify) {
      return rpc(projectId, pluginId, 'tools/call', { name: tool, arguments: args }, turn, recheck, verify)
    },
  }
}
