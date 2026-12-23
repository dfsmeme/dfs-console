import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  collectStages,
  copyOf,
  EDITOR_PLUGIN_ID,
  HOST_API_PREFIX,
  HOST_CARDS_PATH,
  HOST_CREATED_PATH,
  HOST_GENERATE_PATH,
  HOST_HAND_OFFS_PATH,
  HOST_ITEM_USES_PATH,
  HOST_ITEMS_CHANGED_PATH,
  HOST_PROJECTS_PATH,
  HOST_REMOTE_READ_PATH,
  HOST_REMOTE_RENDERS_PATH,
  HOST_STAGES_PATH,
  HOST_THREADS_PATH,
  HOST_TRANSFERS_PATH,
  HOST_VIDEO_PLATFORM_PATH,
  HostCard,
  type HostCardAdded,
  HostCreated,
  HostGenerate,
  type HostGenerated,
  type HostGeneratedImage,
  type HostHandedOff,
  HostHandOff,
  HostItemsChanged,
  type HostItemUses,
  HostItemUsesRequest,
  type HostPluginCall,
  type HostProjects,
  type HostStages,
  type HostThread,
  HostTransfer,
  type HostTransferReply,
  type HostVideoPlatform,
  isRemoteThread,
  localized,
  PLUGIN_CALLER_HEADER,
  PLUGIN_PROJECT_HEADER,
  PLUGIN_TOKEN_HEADER,
  type PluginCard,
  PROJECT_ASSETS_API,
  parseHostPluginPath,
  pluginBase,
  REMOTE_ADOPTION_HEADER,
  REMOTE_READ_BODY_LIMIT,
  REMOTE_REF_PREFIX,
  REMOTE_RENDERS_BODY_LIMIT,
  RemoteAssetAdoption,
  type RemoteReadReply,
  RemoteReadRequest,
  type RemoteRendersReply,
  RemoteRendersRequest,
  STORYBOARD_PLUGIN_ID,
  TURN_THREAD_HEADER,
  VideoPlatform,
  type ViewLinkTarget,
  windowPlugin,
} from '@dfs/contracts'
import { shownTitle } from '../../shared/project-title.ts'
import { type HostClimbSource, handleHostClimbs, isHostClimbPath } from '../climbs/host-routes.ts'
import { hostApiCopy } from '../copy/plugins/host-api.ts'
import { sendJson } from '../http-response.ts'
import { isGlobal, type PluginCaller, type PluginHost } from './host.ts'
import { proxyHttp } from './proxy.ts'

export const HOST_TOKEN_REJECTED = (): string => copyOf(hostApiCopy).badToken
export const OTHER_PROJECT_REJECTED = (): string => copyOf(hostApiCopy).ownProject

export interface HostApiDeps {
  callerOf: (token: string | undefined) => PluginCaller | undefined
  projects: () => { id: string; name: string; title: string | null; dir?: string }[]
  host?: Pick<PluginHost, 'plugins' | 'ensureStarted' | 'acquire'>
  created?: (projectId: string, targets: ViewLinkTarget[]) => string | null
  itemsChanged?: (projectId: string | null, pluginId: string) => void
  itemUses?: (request: HostItemUsesRequest) => Promise<HostItemUses>
  climbs?: { source: HostClimbSource; mediaPath: (image: { hash: string; mimeType: string }) => string | null }
  threads?: HostThreads
  handOff?: (input: HostHandOff) => Promise<HostHandedOff>
  generate?: (pluginId: string, input: HostGenerate) => Promise<HostGenerated>
  remoteAdoption?: (caller: PluginCaller, key: string, thread: string, ids: string[]) => Promise<() => void>
  remoteRead?: (pluginId: string, input: RemoteReadRequest) => Promise<RemoteReadReply>
  remoteRenders?: (projectId: string, input: RemoteRendersRequest) => Promise<RemoteRendersReply>
  transfers?: (owner: string, report: HostTransfer) => HostTransferReply | null
  videoPlatform?: (asked: VideoPlatform | null) => HostVideoPlatform
}

export interface HostThreads {
  get(threadId: string): HostThread | null
  generated(projectId: string, hash: string): boolean
  addCard(threadId: string, plugin: string, card: PluginCard): string
}

export const CREATED_BODY_LIMIT = 64 * 1024
export const CREATED_NEEDS_PROJECT = (): string => copyOf(hostApiCopy).createdProjectOnly
export const CARD_BODY_LIMIT = 64 * 1024
export const THREAD_NOT_FOUND = (): string => copyOf(hostApiCopy).threadMissing
export const OTHER_PROJECT_THREAD = (): string => copyOf(hostApiCopy).ownThreads
export const HAND_OFF_BODY_LIMIT = 64 * 1024
export const GENERATE_BODY_LIMIT = 512 * 1024
export const ITEMS_CHANGED_BODY_LIMIT = 1024
export const ITEM_USES_BODY_LIMIT = 1024 * 1024
export const NO_HAND_OFF = (): string => copyOf(hostApiCopy).noOrchestrator
export const CARD_OTHER_PLUGIN = (): string => copyOf(hostApiCopy).ownWindows

export function isHostApiPath(pathname: string) {
  return pathname === HOST_API_PREFIX.slice(0, -1) || pathname.startsWith(HOST_API_PREFIX)
}

function headerValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

function searchOf(url: string | undefined) {
  const index = (url ?? '').indexOf('?')
  return index < 0 ? '' : (url ?? '').slice(index)
}

async function forwardPluginCall(
  host: NonNullable<HostApiDeps['host']>,
  remoteAdoption: HostApiDeps['remoteAdoption'],
  caller: PluginCaller,
  call: HostPluginCall,
  req: IncomingMessage,
  res: ServerResponse,
) {
  const plugin = host.plugins.find((candidate) => candidate.manifest.id === call.pluginId)
  if (!plugin) return sendJson(res, 404, { error: copyOf(hostApiCopy).noPlugin(call.pluginId) })
  const { name } = plugin.manifest
  if (isGlobal(plugin) !== (call.projectId === null)) {
    return sendJson(res, 404, {
      error: isGlobal(plugin)
        ? copyOf(hostApiCopy).globalPath(localized(name), call.pluginId)
        : copyOf(hostApiCopy).projectPath(localized(name), call.pluginId),
    })
  }
  if (call.projectId !== null && caller.projectId !== null && call.projectId !== caller.projectId) {
    return sendJson(res, 403, { error: OTHER_PROJECT_REJECTED() })
  }
  let status: Awaited<ReturnType<PluginHost['ensureStarted']>>
  try {
    status = await host.ensureStarted(call.projectId, call.pluginId)
  } catch (error) {
    return sendJson(res, 503, { error: copyOf(hostApiCopy).startFailed(localized(name), (error as Error).message) })
  }
  let body: Buffer | undefined
  const key = headerValue(req.headers[REMOTE_ADOPTION_HEADER])
  const thread = headerValue(req.headers[TURN_THREAD_HEADER])
  if (call.pluginId === EDITOR_PLUGIN_ID && call.path === PROJECT_ASSETS_API.add && (key || isRemoteThread(thread))) {
    try {
      if (!remoteAdoption || !key || !thread || !isRemoteThread(thread) || req.method !== 'POST')
        return sendJson(res, 403, { error: OTHER_PROJECT_REJECTED() })
      const text = await readBody(req, REMOTE_READ_BODY_LIMIT)
      const { assetId, adopt, remaining } = RemoteAssetAdoption.parse(JSON.parse(text ?? 'null'))
      const recheck = await remoteAdoption(caller, key, thread, [assetId, ...remaining])
      recheck()
      body = Buffer.from(JSON.stringify({ assetId, adopt }))
    } catch {
      return sendJson(res, 403, { error: OTHER_PROJECT_REJECTED() })
    }
  }
  const target = status?.state === 'running' ? host.acquire(call.projectId, call.pluginId) : undefined
  if (!target)
    return sendJson(res, 503, {
      error: copyOf(hostApiCopy).notRunning(
        localized(name),
        status?.reason ? copyOf(hostApiCopy).reason(status.reason) : '',
      ),
    })
  const project = caller.projectId ?? call.projectId
  proxyHttp(req, res, target, {
    path: `${pluginBase(call.projectId, call.pluginId)}${call.path}${searchOf(req.url)}`,
    body,
    setHeaders: {
      [PLUGIN_CALLER_HEADER]: caller.pluginId,
      ...(project ? { [PLUGIN_PROJECT_HEADER]: project } : {}),
      ...(body ? { 'content-length': String(body.length) } : {}),
    },
  })
}

function readBody(req: IncomingMessage, limit: number) {
  return new Promise<string | null>((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size <= limit) chunks.push(chunk)
    })
    req.on('end', () => resolve(size > limit ? null : Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

async function handleCreated(deps: HostApiDeps, caller: PluginCaller, req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' })
  if (caller.projectId === null) return sendJson(res, 400, { error: CREATED_NEEDS_PROJECT() })
  const text = await readBody(req, CREATED_BODY_LIMIT)
  if (text === null) return sendJson(res, 413, { error: 'Declaration too large' })
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return sendJson(res, 400, { error: 'Expected JSON: {"targets": [{"window": …}]}' })
  }
  const parsed = HostCreated.safeParse(json)
  if (!parsed.success)
    return sendJson(res, 400, { error: `Invalid declaration: ${parsed.error.issues[0]?.message ?? ''}` })
  const threadId = deps.created?.(caller.projectId, parsed.data.targets) ?? null
  sendJson(res, 200, { threadId })
}

function threadFor(deps: HostApiDeps, caller: PluginCaller, threadId: string) {
  const thread = deps.threads?.get(threadId) ?? null
  if (!thread) return { status: 404 as const, error: THREAD_NOT_FOUND() }
  if (caller.projectId !== null && thread.projectId !== caller.projectId)
    return { status: 403 as const, error: OTHER_PROJECT_THREAD() }
  return { thread }
}

export const TRANSFER_BODY_LIMIT = 8 * 1024

async function handleTransfer(deps: HostApiDeps, caller: PluginCaller, req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' })
  if (!deps.transfers) return sendJson(res, 404, { error: 'No such endpoint' })
  const text = await readBody(req, TRANSFER_BODY_LIMIT)
  if (text === null) return sendJson(res, 413, { error: 'Report too large' })
  const parsed = HostTransfer.safeParse(JSON.parse(text))
  if (!parsed.success) return sendJson(res, 400, { error: `Invalid report: ${parsed.error.issues[0]?.message ?? ''}` })
  const found = threadFor(deps, caller, parsed.data.threadId)
  if (!('thread' in found)) return sendJson(res, found.status, { error: found.error })
  const reply = deps.transfers(`${caller.pluginId}\u0000${caller.projectId ?? ''}`, parsed.data)
  if (!reply) return sendJson(res, 404, { error: 'No such transfer' })
  sendJson(res, 200, reply)
}

async function handleCards(deps: HostApiDeps, caller: PluginCaller, req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' })
  const text = await readBody(req, CARD_BODY_LIMIT)
  if (text === null) return sendJson(res, 413, { error: 'Card too large' })
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return sendJson(res, 400, { error: 'Expected JSON: {"threadId": …, "card": {"window": …, "title": …}}' })
  }
  const parsed = HostCard.safeParse(json)
  if (!parsed.success) return sendJson(res, 400, { error: `Invalid card: ${parsed.error.issues[0]?.message ?? ''}` })
  const { threadId, card } = parsed.data
  if (windowPlugin(card.window) !== caller.pluginId) return sendJson(res, 403, { error: CARD_OTHER_PLUGIN() })
  const found = threadFor(deps, caller, threadId)
  if (!('thread' in found)) return sendJson(res, found.status, { error: found.error })
  const body: HostCardAdded = { itemId: deps.threads?.addCard(threadId, caller.pluginId, card) ?? '' }
  sendJson(res, 200, body)
}

async function handleHandOff(deps: HostApiDeps, caller: PluginCaller, req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' })
  if (!deps.handOff) return sendJson(res, 404, { error: NO_HAND_OFF() })
  const text = await readBody(req, HAND_OFF_BODY_LIMIT)
  if (text === null) return sendJson(res, 413, { error: 'Handoff card too large' })
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return sendJson(res, 400, { error: 'Expected JSON: {"threadId": …, "title": …, "text": …}' })
  }
  const parsed = HostHandOff.safeParse(json)
  if (!parsed.success)
    return sendJson(res, 400, { error: `Invalid handoff card: ${parsed.error.issues[0]?.message ?? ''}` })
  const found = threadFor(deps, caller, parsed.data.threadId)
  if (!('thread' in found)) return sendJson(res, found.status, { error: found.error })
  try {
    sendJson(res, 200, await deps.handOff(parsed.data))
  } catch (error) {
    sendJson(res, 409, { error: (error as Error).message })
  }
}

async function handleGenerate(deps: HostApiDeps, caller: PluginCaller, req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' })
  if (caller.projectId !== null) return sendJson(res, 403, { error: copyOf(hostApiCopy).generateGlobal })
  if (!deps.generate) return sendJson(res, 404, { error: 'No such endpoint' })
  const text = await readBody(req, GENERATE_BODY_LIMIT)
  if (text === null) return sendJson(res, 413, { error: 'Request too large' })
  const parsed = HostGenerate.safeParse(JSON.parse(text))
  if (!parsed.success) return sendJson(res, 400, { error: `Invalid request: ${parsed.error.issues[0]?.message ?? ''}` })
  sendJson(res, 200, await deps.generate(caller.pluginId, parsed.data))
}

async function handleItemsChanged(deps: HostApiDeps, caller: PluginCaller, req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' })
  const text = await readBody(req, ITEMS_CHANGED_BODY_LIMIT)
  if (text === null) return sendJson(res, 413, { error: 'Notice too large' })
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return sendJson(res, 400, { error: 'Expected JSON: {"projectId": …}' })
  }
  const parsed = HostItemsChanged.safeParse(json)
  if (!parsed.success) return sendJson(res, 400, { error: `Invalid notice: ${parsed.error.issues[0]?.message ?? ''}` })
  if (caller.projectId !== null && parsed.data.projectId !== caller.projectId)
    return sendJson(res, 403, { error: OTHER_PROJECT_REJECTED() })
  deps.itemsChanged?.(parsed.data.projectId, caller.pluginId)
  sendJson(res, 200, { ok: true })
}

async function handleItemUses(deps: HostApiDeps, caller: PluginCaller, req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' })
  if (caller.projectId !== null) return sendJson(res, 403, { error: OTHER_PROJECT_REJECTED() })
  if (!deps.itemUses) return sendJson(res, 404, { error: 'No such endpoint' })
  const text = await readBody(req, ITEM_USES_BODY_LIMIT)
  if (text === null) return sendJson(res, 413, { error: 'Request too large' })
  const parsed = HostItemUsesRequest.safeParse(JSON.parse(text))
  if (!parsed.success) return sendJson(res, 400, { error: `Invalid request: ${parsed.error.issues[0]?.message ?? ''}` })
  sendJson(res, 200, await deps.itemUses(parsed.data))
}

async function handleRemoteRead(deps: HostApiDeps, caller: PluginCaller, req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' })
  if (!deps.remoteRead) return sendJson(res, 404, { error: 'No such endpoint' })
  const text = await readBody(req, REMOTE_READ_BODY_LIMIT)
  if (text === null) return sendJson(res, 413, { error: 'Request too large' })
  const parsed = RemoteReadRequest.safeParse(JSON.parse(text))
  if (!parsed.success) return sendJson(res, 400, { error: `Invalid request: ${parsed.error.issues[0]?.message ?? ''}` })
  sendJson(res, 200, await deps.remoteRead(caller.pluginId, parsed.data))
}

async function handleRemoteRenders(deps: HostApiDeps, caller: PluginCaller, req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' })
  if (!deps.remoteRenders || caller.pluginId !== 'editor' || !caller.projectId?.startsWith(REMOTE_REF_PREFIX))
    return sendJson(res, 403, { error: OTHER_PROJECT_REJECTED() })
  const text = await readBody(req, REMOTE_RENDERS_BODY_LIMIT)
  if (text === null) return sendJson(res, 413, { error: 'Request too large' })
  const parsed = RemoteRendersRequest.safeParse(JSON.parse(text))
  if (!parsed.success) return sendJson(res, 400, { error: `Invalid request: ${parsed.error.issues[0]?.message ?? ''}` })
  sendJson(res, 200, await deps.remoteRenders(caller.projectId, parsed.data))
}

function handleThread(deps: HostApiDeps, caller: PluginCaller, req: IncomingMessage, res: ServerResponse, id: string) {
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'GET only' })
  const found = threadFor(deps, caller, id)
  if (!('thread' in found)) return sendJson(res, found.status, { error: found.error })
  sendJson(res, 200, found.thread)
}

const GENERATED_IMAGE = /^\/([\w-]+)\/generated-images\/([0-9a-f]{64})$/

function handleGeneratedImage(
  deps: HostApiDeps,
  caller: PluginCaller,
  req: IncomingMessage,
  res: ServerResponse,
  [, id = '', hash = '']: RegExpExecArray,
) {
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'GET only' })
  const found = threadFor(deps, caller, id)
  if (!found.thread) return sendJson(res, found.status, { error: found.error })
  const body: HostGeneratedImage = { generated: deps.threads?.generated(found.thread.projectId, hash) ?? false }
  sendJson(res, 200, body)
}

function handleVideoPlatform(deps: HostApiDeps, caller: PluginCaller, req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'GET only' })
  if (!deps.videoPlatform || caller.pluginId !== STORYBOARD_PLUGIN_ID || caller.projectId === null)
    return sendJson(res, 403, { error: copyOf(hostApiCopy).videoStoryboardOnly })
  const asked = new URLSearchParams(searchOf(req.url)).get('platform')
  const platform = VideoPlatform.nullable().safeParse(asked)
  if (!platform.success) return sendJson(res, 400, { error: 'No such video platform' })
  deps.host?.acquire(caller.projectId, caller.pluginId)
  res.setHeader('cache-control', 'no-store')
  sendJson(res, 200, deps.videoPlatform(platform.data))
}

function threadIdOf(pathname: string) {
  const prefix = `${HOST_THREADS_PATH}/`
  if (!pathname.startsWith(prefix)) return null
  const rest = pathname.slice(prefix.length)
  if (!rest || rest.includes('/')) return null
  try {
    return decodeURIComponent(rest)
  } catch {
    return null
  }
}

export function handleHostApi(deps: HostApiDeps, req: IncomingMessage, res: ServerResponse, pathname: string) {
  const caller = deps.callerOf(headerValue(req.headers[PLUGIN_TOKEN_HEADER]))
  if (!caller) return sendJson(res, 401, { error: HOST_TOKEN_REJECTED() })
  if (pathname === HOST_REMOTE_RENDERS_PATH || caller.projectId?.startsWith(REMOTE_REF_PREFIX)) {
    if (pathname !== HOST_REMOTE_RENDERS_PATH) return sendJson(res, 403, { error: OTHER_PROJECT_REJECTED() })
    handleRemoteRenders(deps, caller, req, res).catch((error: Error) => {
      if (!res.headersSent) sendJson(res, 400, { error: error.message })
      else res.destroy()
    })
    return
  }
  if (pathname === HOST_PROJECTS_PATH) {
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'GET only' })
    const body: HostProjects = {
      projects: deps.projects().map((project) => ({
        id: project.id as HostProjects['projects'][number]['id'],
        name: project.name,
        title: shownTitle(project),
        dir: project.dir ?? null,
      })),
    }
    return sendJson(res, 200, body)
  }
  if (pathname === HOST_STAGES_PATH) {
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'GET only' })
    const plugins = (deps.host?.plugins ?? []).map(({ manifest }) => ({
      id: manifest.id,
      name: manifest.name,
      stages: manifest.stages.map(({ guide: _guide, ...stage }) => stage),
    }))
    const body: HostStages = { stages: collectStages(plugins) }
    return sendJson(res, 200, body)
  }
  if (pathname === HOST_CREATED_PATH) {
    handleCreated(deps, caller, req, res).catch((error: Error) => {
      if (!res.headersSent) sendJson(res, 400, { error: error.message })
      else res.destroy()
    })
    return
  }
  if (pathname === HOST_CARDS_PATH) {
    handleCards(deps, caller, req, res).catch((error: Error & { status?: unknown }) => {
      if (res.headersSent) return res.destroy()
      sendJson(res, typeof error.status === 'number' ? error.status : 400, { error: error.message })
    })
    return
  }
  if (pathname === HOST_TRANSFERS_PATH) {
    handleTransfer(deps, caller, req, res).catch((error: Error) => {
      if (!res.headersSent) sendJson(res, 400, { error: error.message })
      else res.destroy()
    })
    return
  }
  if (pathname === HOST_HAND_OFFS_PATH) {
    handleHandOff(deps, caller, req, res).catch((error: Error) => {
      if (!res.headersSent) sendJson(res, 400, { error: error.message })
      else res.destroy()
    })
    return
  }
  if (pathname === HOST_GENERATE_PATH) {
    handleGenerate(deps, caller, req, res).catch((error: Error) => {
      if (!res.headersSent) sendJson(res, 400, { error: error.message })
      else res.destroy()
    })
    return
  }
  if (pathname === HOST_ITEMS_CHANGED_PATH) {
    handleItemsChanged(deps, caller, req, res).catch((error: Error) => {
      if (!res.headersSent) sendJson(res, 400, { error: error.message })
      else res.destroy()
    })
    return
  }
  if (pathname === HOST_ITEM_USES_PATH) {
    handleItemUses(deps, caller, req, res).catch((error: Error) => {
      if (!res.headersSent) sendJson(res, 400, { error: error.message })
      else res.destroy()
    })
    return
  }
  if (pathname === HOST_REMOTE_READ_PATH) {
    handleRemoteRead(deps, caller, req, res).catch((error: Error) => {
      if (!res.headersSent) sendJson(res, 400, { error: error.message })
      else res.destroy()
    })
    return
  }
  const image = pathname.startsWith(HOST_THREADS_PATH)
    ? GENERATED_IMAGE.exec(pathname.slice(HOST_THREADS_PATH.length))
    : null
  if (image) return handleGeneratedImage(deps, caller, req, res, image)
  if (pathname === HOST_VIDEO_PLATFORM_PATH) return handleVideoPlatform(deps, caller, req, res)
  const threadId = threadIdOf(pathname)
  if (threadId !== null) return handleThread(deps, caller, req, res, threadId)
  if (deps.climbs && isHostClimbPath(pathname))
    return handleHostClimbs(deps.climbs.source, caller, req, res, pathname, deps.climbs.mediaPath)
  const call = deps.host ? parseHostPluginPath(pathname) : null
  if (call && deps.host) {
    forwardPluginCall(deps.host, deps.remoteAdoption, caller, call, req, res).catch((error: Error) => {
      if (!res.headersSent) sendJson(res, 502, { error: error.message })
      else res.destroy()
    })
    return
  }
  sendJson(res, 404, { error: 'No such endpoint' })
}
