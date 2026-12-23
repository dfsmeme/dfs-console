import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { appendFile, mkdir, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { buffer } from 'node:stream/consumers'
import {
  AssetId,
  copyOf,
  HOST_REMOTE_READ_PATH,
  parseRemoteRef,
  REMOTE_READ_TIMEOUT_MS,
  type RemotePluginRead,
  RemoteReadReply,
  type RemoteReadScope,
  remoteMachineLabel,
  remoteMachineSameName,
  remoteRef,
} from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import type {
  AssetKind,
  RemoteAssetItem,
  RemoteAssetsResponse,
  RemoteMachineAssets,
  RemotePreviewStatus,
} from '../shared/api.ts'
import { sourceCopy } from '../shared/copy/sources.ts'
import { matchesRemoteFilter } from '../shared/remote-filter.ts'
import { remoteText } from './agent-text/remote.ts'
import { isAssetKind } from './catalog.ts'
import { remotePreviewCopy } from './copy/remote-preview.ts'
import type { HostClient } from './host-client.ts'
import type { AssetRecord, Library } from './library.ts'
import { type AssetTools, callTool, LOOK_AT_ASSET } from './mcp.ts'
import type { Originals } from './originals.ts'
import {
  type PreviewAnswer,
  type PreviewChunk,
  type PreviewFailure,
  REMOTE_PREVIEW_CHUNK,
  REMOTE_PREVIEW_SECONDS,
} from './remote-preview.ts'
import { TRANSCRIBE_ASSET } from './transcribe-tool.ts'

export const REMOTE_FIND_LIMIT = 200
export const REMOTE_CACHE_LIMIT = 20_000
export const REMOTE_TOOLS = [LOOK_AT_ASSET, TRANSCRIBE_ASSET] as const
const THUMB_LIMIT = 256 * 1024
export const REMOTE_TOOL_WAIT_MS = REMOTE_READ_TIMEOUT_MS - 8000

const say = () => agentCopy(remoteText)

export const REMOTE_NOT_SHARED = 'not-shared'

function refusal(error: string, code: unknown, name: string): Extract<RemotePreviewStatus, { state: 'failed' }> {
  if (code === REMOTE_NOT_SHARED) return notShared(name)
  return { state: 'failed', reason: error }
}

function notShared(name: string) {
  return { state: 'failed', reason: say().notShared(name), code: REMOTE_NOT_SHARED } as const
}

function previewFailure(failure: PreviewFailure, name: string): RemotePreviewStatus {
  const copy = copyOf(remotePreviewCopy)
  if (failure.code === 'no-ffmpeg') return { state: 'failed', reason: copy.noFfmpeg(name) }
  if (failure.code === 'failed')
    return { state: 'failed', reason: copy.failed(name, typeof failure.detail === 'string' ? failure.detail : '') }
  if (failure.code === 'not-media') return { state: 'failed', reason: copy.notMedia }
  return { state: 'failed', reason: failure.reason }
}

export type RemoteFoundItem = Omit<RemoteAssetItem, 'ref' | 'machine' | 'machineName'> & { projects?: string[] }

type CachedAsset = Omit<RemoteFoundItem, 'projects'> & { grants?: string[]; every?: boolean }

export interface OriginDeps {
  library: Pick<Library, 'list' | 'get'>
  originals?: Originals
  projectName?: (id: string) => string
  tools: AssetTools
  thumbnail: (record: AssetRecord) => Promise<string | null>
  preview?: (record: AssetRecord, machine: string, offset: number) => Promise<PreviewAnswer>
  toolWait?: number
}

function foundOf(record: AssetRecord, thumbnail: boolean): RemoteFoundItem {
  return {
    id: record.id,
    name: record.name,
    kind: record.kind,
    mimeType: record.mimeType,
    size: record.size,
    duration: record.duration,
    width: record.width,
    height: record.height,
    uploadedAt: record.uploadedAt,
    hash: record.hash,
    ext: record.ext,
    thumbnail,
  }
}

function isVisible(deps: OriginDeps, projects: readonly string[], id: string) {
  return projects.some(
    (project) => deps.library.list({ project, remote: true, among: [id], limit: 1 }).records.length > 0,
  )
}

async function readOriginal(originals: Originals, record: AssetRecord, offset: unknown) {
  const bad = { error: copyOf(sourceCopy).unavailable }
  if (
    offset !== null &&
    (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0 || offset >= record.size)
  )
    return bad
  const source = await originals.openVerified(record)
  if (!source) return bad
  try {
    const data =
      offset === null
        ? null
        : await buffer(source.stream(offset, Math.min(record.size, offset + REMOTE_PREVIEW_CHUNK) - 1))
    if (!(await originals.unchanged(record, source))) return bad
    return { hash: record.hash, offset, data: data?.toString('base64') ?? null }
  } finally {
    await source.close()
  }
}

export async function answerRemoteRead(deps: OriginDeps, body: RemotePluginRead): Promise<unknown> {
  const request = (body.request && typeof body.request === 'object' ? body.request : {}) as Record<string, unknown>
  const projects = body.projects
  if (request.op === 'find') {
    const query = typeof request.query === 'string' && request.query.trim() ? request.query.trim() : null
    const kind = isAssetKind(request.kind) ? request.kind : null
    const limit = Math.min(REMOTE_FIND_LIMIT, Math.max(1, Number(request.limit) || REMOTE_FIND_LIMIT))
    const seen = new Map<string, AssetRecord>()
    const within = new Map<string, Set<string>>()
    let incomplete = false
    for (const project of projects) {
      const listed = deps.library.list({ project, remote: true, query, kind })
      if (listed.total > listed.records.length) incomplete = true
      for (const record of listed.records) {
        seen.set(record.id, record)
        within.set(record.id, (within.get(record.id) ?? new Set()).add(project))
      }
    }
    const all = [...seen.values()].sort((a, b) => b.uploadedAt - a.uploadedAt || b.id.localeCompare(a.id))
    if (request.catalog === true && deps.originals) {
      const { originals } = deps
      const from =
        typeof request.from === 'number' && Number.isSafeInteger(request.from) && request.from >= 0 ? request.from : 0
      const assets = all.slice(from, from + limit).map((record) => {
        const visible = [...(within.get(record.id) ?? [])]
        const refs = originals.library.usesOf(record.id)
        const membership = visible.map((id) => {
          const ref = refs.find((r) => r.projectId === id)
          const file = record.projectId === id ? record.folderPath : ref?.path
          return {
            id,
            name: deps.projectName?.(id) ?? id,
            used: !!ref,
            folder: file?.includes('/') ? file.slice(0, file.lastIndexOf('/')) : null,
          }
        })
        return {
          ...foundOf(record, record.media === 'video' || record.media === 'image'),
          projects: visible,
          membership,
          missing: !originals.present(record),
        }
      })
      return {
        assets,
        total: all.length,
        from,
        incomplete,
        revision: `${originals.library.run}-${originals.library.revision}`,
      }
    }
    const assets = await Promise.all(
      all.slice(0, limit).map(async (record) => ({
        ...foundOf(record, (await deps.thumbnail(record)) !== null),
        projects: [...(within.get(record.id) ?? [])].sort(),
      })),
    )
    return { assets, total: all.length }
  }
  const id = typeof request.id === 'string' ? request.id : ''
  const record = id ? deps.library.get(id) : null
  const notAllowed = () => ({ error: say().notShared(body.machine), code: REMOTE_NOT_SHARED })
  if (!record || !isVisible(deps, projects, id)) return notAllowed()
  if (request.op === 'original' && deps.originals) {
    const project = typeof request.project === 'string' ? request.project : ''
    if (request.offset === null && deps.originals.library.downloaded(id)) return notAllowed()
    if (!projects.includes(project) || request.hash !== record.hash || !isVisible(deps, [project], id))
      return notAllowed()
    const reply = await readOriginal(deps.originals, record, request.offset).catch(() => ({
      error: copyOf(sourceCopy).unavailable,
    }))
    return isVisible(deps, [project], id) ? reply : notAllowed()
  }
  if (request.op === 'thumb') {
    const file = await deps.thumbnail(record)
    const data = file ? await readFile(file).catch(() => null) : null
    if (!data || data.length > THUMB_LIMIT) return { thumb: null }
    return { thumb: { data: data.toString('base64'), type: file?.endsWith('.webp') ? 'image/webp' : 'image/jpeg' } }
  }
  if (request.op === 'preview') {
    if (!deps.preview) return { error: say().unknownRequest }
    return { preview: await deps.preview(record, body.machine, Number(request.offset) || 0) }
  }
  if (request.op === 'get') {
    return {
      asset: {
        ...foundOf(record, false),
        machine: body.machine,
        projects: projects.filter((project) => isVisible(deps, [project], id)),
      },
    }
  }
  if (request.op === 'tool' && (REMOTE_TOOLS as readonly unknown[]).includes(request.name)) {
    const args = (request.arguments && typeof request.arguments === 'object' ? request.arguments : {}) as Record<
      string,
      unknown
    >
    const fields = { ...args, asset_id: id, asset_ids: undefined }
    const work = callTool(deps.tools, request.name as string, fields, null).then((result) => ({ result }))
    work.catch(() => {})
    let timer: NodeJS.Timeout | undefined
    const pending = new Promise<{ pending: true }>((resolve) => {
      timer = setTimeout(() => resolve({ pending: true }), deps.toolWait ?? REMOTE_TOOL_WAIT_MS)
    })
    return Promise.race([work, pending]).finally(() => clearTimeout(timer))
  }
  return { error: say().unknownRequest }
}

interface MachineCache {
  name: string
  seenAt: number
  assets: CachedAsset[]
  catalogScope?: string
  catalogRevision?: string
}

function scopeOf(scope: RemoteReadScope | undefined) {
  return scope?.length ? JSON.stringify(scope.map(({ project, key }) => [project, key]).sort()) : undefined
}

function withGrants(asset: RemoteFoundItem, scope: RemoteReadScope | undefined): CachedAsset {
  const { projects, ...rest } = asset
  if (!scope) return rest
  if (!Array.isArray(projects)) return { ...rest, grants: scope.map((entry) => entry.key), every: true }
  const keys = new Map(scope.map((entry) => [entry.project, entry.key]))
  if (rest.membership)
    rest.membership = rest.membership.flatMap((m) => {
      const key = keys.get(m.id)
      return key && projects.includes(m.id) ? [{ ...m, key }] : []
    })
  return { ...rest, grants: [...new Set(projects.flatMap((project) => keys.get(project) ?? []))] }
}

function stillGranted(asset: CachedAsset, scope: RemoteReadScope | undefined) {
  if (!scope) return true
  const keys = new Set(scope.map((entry) => entry.key))
  if (!asset.grants?.length) return false
  return asset.every ? asset.grants.every((key) => keys.has(key)) : asset.grants.some((key) => keys.has(key))
}

function shown(
  { grants: _grants, every: _every, ...asset }: CachedAsset,
  scope: RemoteReadScope | undefined,
): RemoteFoundItem {
  if (asset.membership)
    asset.membership = asset.membership.filter((m) => scope?.some((s) => s.project === m.id && s.key === m.key))
  return asset
}

export class Disconnected extends Error {
  constructor() {
    super(copyOf(sourceCopy).unavailable)
  }
}

export class RemoteAssets {
  readonly #host: Pick<HostClient, 'post' | 'available'>
  readonly #dir: string
  readonly #now: () => number
  readonly #previews = new Map<string, Promise<RemotePreviewStatus>>()
  readonly #fetching = new Set<{ machine: string; id: string; lapsed: boolean }>()

  constructor(host: Pick<HostClient, 'post' | 'available'>, cacheDir: string, now: () => number = Date.now) {
    this.#host = host
    this.#dir = path.join(cacheDir, 'remote')
    this.#now = now
  }

  get available() {
    return this.#host.available
  }

  async #reply(machine: string | null, request: unknown, stop?: AbortSignal): Promise<RemoteReadReply | null> {
    const timeout = AbortSignal.timeout(REMOTE_READ_TIMEOUT_MS + 5000)
    const res = await this.#host.post(
      HOST_REMOTE_READ_PATH,
      { machine, request },
      stop ? AbortSignal.any([stop, timeout]) : timeout,
    )
    if (!res.ok) return null
    const parsed = RemoteReadReply.safeParse(await res.json().catch(() => null))
    return parsed.success ? parsed.data : null
  }

  async #ask(machine: string | null, request: unknown): Promise<RemoteReadReply> {
    return (await this.#reply(machine, request)) ?? { machines: [] }
  }

  #cacheFile(machine: string) {
    return path.join(this.#dir, `${encodeURIComponent(machine)}.json`)
  }

  #readCache(machine: string): MachineCache | null {
    try {
      return JSON.parse(readFileSync(this.#cacheFile(machine), 'utf8')) as MachineCache
    } catch {
      return null
    }
  }

  #forgetOthers(listed: readonly string[]) {
    const kept = new Set(listed.map((machine) => encodeURIComponent(machine)))
    let names: string[] = []
    try {
      names = readdirSync(this.#dir)
    } catch {
      return
    }
    for (const fetching of this.#fetching) if (!kept.has(encodeURIComponent(fetching.machine))) fetching.lapsed = true
    for (const name of names) {
      if (!name.endsWith('.json') || kept.has(name.slice(0, -'.json'.length))) continue
      const encoded = name.slice(0, -'.json'.length)
      rmSync(path.join(this.#dir, name), { force: true })
      for (const kind of ['thumbs', 'previews'])
        rmSync(path.join(this.#dir, kind, encoded), { recursive: true, force: true })
    }
  }

  #forgetDerived(machine: string, ids: readonly string[]) {
    for (const fetching of this.#fetching)
      if (fetching.machine === machine && ids.includes(fetching.id)) fetching.lapsed = true
    for (const id of ids) {
      const thumb = this.#thumbFile(machine, id)
      const preview = this.#previewFile(machine, id)
      for (const file of [thumb, `${thumb}.type`, preview, `${preview}.json`]) rmSync(file, { force: true })
    }
  }

  #lapsed(machine: string, cache: MachineCache | null, scope: RemoteReadScope | undefined) {
    const lapsed = (cache?.assets ?? []).filter((asset) => !stillGranted(asset, scope))
    this.#forgetDerived(
      machine,
      lapsed.map((asset) => asset.id),
    )
    return new Set(lapsed.map((asset) => asset.id))
  }

  #remember(
    machine: string,
    name: string,
    assets: CachedAsset[],
    scope: RemoteReadScope | undefined,
    mode: 'catalog' | 'complete' | 'filtered' | 'partial',
    revision?: string,
  ) {
    const cache = this.#readCache(machine)
    const lapsed = this.#lapsed(machine, cache, scope)
    const previous = (cache?.assets ?? []).filter((asset) => !lapsed.has(asset.id))
    const complete = mode === 'complete' || mode === 'catalog'
    const earlier = complete ? [] : previous
    const known = new Map(earlier.map((asset) => [asset.id, asset]))
    const old = new Map(previous.map((asset) => [asset.id, asset]))
    let unchanged =
      mode === 'filtered' &&
      !!revision &&
      !lapsed.size &&
      cache?.catalogScope === scopeOf(scope) &&
      revision === cache?.catalogRevision
    for (const asset of assets) {
      if (!stillGranted(asset, scope)) continue
      const prev = old.get(asset.id)
      if (prev && prev.hash !== asset.hash) this.#forgetDerived(machine, [asset.id])
      if (prev && prev.hash === asset.hash && !asset.membership && prev.membership)
        asset.membership = prev.membership.filter((m) => m.key && asset.grants?.includes(m.key))
      if (!prev || prev.hash !== asset.hash || JSON.stringify(prev.membership) !== JSON.stringify(asset.membership))
        unchanged = false
      known.set(asset.id, asset)
    }
    if (complete)
      this.#forgetDerived(
        machine,
        previous.filter((a) => !known.has(a.id)).map((a) => a.id),
      )
    const kept = [...known.values()].sort((a, b) => b.uploadedAt - a.uploadedAt).slice(0, REMOTE_CACHE_LIMIT)
    mkdirSync(this.#dir, { recursive: true })
    const catalogScope = mode === 'catalog' || unchanged ? scopeOf(scope) : undefined
    const saved: MachineCache = { name, seenAt: this.#now(), assets: kept, catalogScope, catalogRevision: revision }
    writeFileSync(this.#cacheFile(machine), JSON.stringify(saved))
  }

  #cached(machine: string, scope: RemoteReadScope | undefined) {
    const cache = this.#readCache(machine)
    if (!cache) return null
    const lapsed = this.#lapsed(machine, cache, scope)
    if (!lapsed.size) return cache
    const kept = { ...cache, catalogScope: undefined, assets: cache.assets.filter((asset) => !lapsed.has(asset.id)) }
    writeFileSync(this.#cacheFile(machine), JSON.stringify(kept))
    return kept
  }

  async original(
    item: { machine: string; id: string; hash: string; project: string; key: string },
    offset: number | null,
    signal?: AbortSignal,
  ) {
    const { machine, id, hash, project, key } = item
    const reply = await this.#reply(machine, { op: 'original', id, hash, project, offset }, signal)
    const answer = reply?.machines.find((m) => m.machine === machine)
    if (!reply || (answer && !answer.online)) throw new Disconnected()
    if (!answer?.ok || !answer.scope?.some((s) => s.project === project && s.key === key))
      throw new Error(copyOf(sourceCopy).stale)
    const result = answer.result as { hash?: string; offset?: number | null; data?: string | null; error?: unknown }
    if (
      result?.hash !== hash ||
      result.error ||
      result.offset !== offset ||
      (offset === null ? result.data !== null : typeof result.data !== 'string')
    )
      throw new Error(copyOf(sourceCopy).unavailable)
    const bytes = Buffer.from(result.data ?? '', 'base64')
    if (offset !== null && (!bytes.length || bytes.length > REMOTE_PREVIEW_CHUNK))
      throw new Error(copyOf(sourceCopy).unavailable)
    return bytes
  }

  async list(filter: {
    machine: string | null
    query: string | null
    kind: AssetKind | null
    catalog?: boolean
  }): Promise<RemoteAssetsResponse> {
    if (!this.#host.available) return { machines: [] }
    const request = { op: 'find', query: filter.query, kind: filter.kind, ...(filter.catalog ? { catalog: true } : {}) }
    const reply = await this.#reply(filter.machine, request)
    if (!reply) return { machines: [] }
    if (filter.machine === null) this.#forgetOthers(reply.machines.map((answer) => answer.machine))
    const complete = !filter.query && !filter.kind
    const machines = await Promise.all(
      reply.machines.map(async (answer): Promise<RemoteMachineAssets> => {
        const stamp = (asset: RemoteFoundItem): RemoteAssetItem => ({
          ...asset,
          ref: remoteRef(answer.machine, asset.id),
          ...(filter.catalog
            ? {
                thumbCached: existsSync(this.#thumbFile(answer.machine, asset.id)),
                previewCached: !!this.previewFile(answer.machine, asset.id),
              }
            : {}),
          machine: answer.machine,
          machineName: answer.name,
        })
        const who = {
          machine: answer.machine,
          name: answer.name,
          fingerprint: answer.fingerprint ?? null,
          sameName: remoteMachineSameName(answer, reply.machines),
        }
        type Page = {
          assets?: RemoteFoundItem[]
          total?: number
          error?: string
          from?: number
          incomplete?: boolean
          revision?: string
        }
        const result = answer.result as Page | undefined
        if (answer.ok && result?.from === 0 && Array.isArray(result.assets)) {
          while (result.assets.length < (result.total ?? 0) && result.assets.length < REMOTE_CACHE_LIMIT) {
            const from = result.assets.length
            const next = (await this.#reply(answer.machine, { ...request, from }))?.machines[0]
            const page = next?.result as Page | undefined
            if (!next || next.machine !== answer.machine || scopeOf(next.scope) !== scopeOf(answer.scope))
              throw new Error(copyOf(sourceCopy).stale)
            if (
              !next.ok ||
              page?.revision !== result.revision ||
              page?.incomplete ||
              page?.from !== from ||
              page.total !== result.total ||
              !Array.isArray(page.assets) ||
              !page.assets.length
            ) {
              result.incomplete = true
              break
            }
            if (!result.revision) result.incomplete = true
            result.assets.push(...page.assets)
          }
          if (new Set(result.assets.map((item) => item.id)).size !== result.assets.length)
            throw new Error(copyOf(sourceCopy).stale)
        }
        if (answer.ok && Array.isArray(result?.assets)) {
          const found = result.assets
            .filter((asset) => AssetId.safeParse(asset.id).success)
            .map((asset) => withGrants(asset, answer.scope))
          const granted = found.filter((asset) => stillGranted(asset, answer.scope))
          const partial =
            result.incomplete ||
            result.assets.length > REMOTE_CACHE_LIMIT ||
            (result.total !== undefined && (result.assets.length !== result.total || granted.length !== result.total))
          const whole = complete && !partial && result.total !== undefined
          const catalog =
            !!filter.catalog && !!answer.scope && result.from === 0 && granted.every((f) => !!f.membership?.length)
          const mode =
            partial || (filter.catalog && result.total === undefined)
              ? 'partial'
              : !complete
                ? 'filtered'
                : catalog
                  ? 'catalog'
                  : 'complete'
          this.#remember(answer.machine, answer.name, found, answer.scope, mode, result.revision)
          return {
            ...who,
            online: true,
            ...(filter.catalog
              ? {
                  incomplete: !whole,
                  offlineSupported: catalog,
                }
              : {}),
            stale: false,
            seenAt: this.#now(),
            error: null,
            assets: granted.map((asset) => stamp(shown(asset, answer.scope))),
            total: Math.max(granted.length, (result.total ?? found.length) - (found.length - granted.length)),
          }
        }
        const cache = this.#cached(answer.machine, answer.scope)
        const cached = (cache?.assets ?? []).filter((asset) => matchesRemoteFilter(asset, filter.query, filter.kind))
        return {
          ...who,
          online: false,
          ...(filter.catalog
            ? {
                incomplete: !complete || !cache?.catalogScope || cache.catalogScope !== scopeOf(answer.scope),
                offlineSupported: !!answer.scope && (!cached.length || cached.some((f) => !!f.membership?.length)),
              }
            : {}),
          stale: true,
          seenAt: cache?.seenAt ?? null,
          error: answer.error ?? result?.error ?? null,
          assets: cached.map((asset) => stamp(shown(asset, answer.scope))),
          total: cached.length,
        }
      }),
    )
    return { machines }
  }

  #thumbFile(machine: string, id: string) {
    return path.join(this.#dir, 'thumbs', encodeURIComponent(machine), `${encodeURIComponent(id)}`)
  }

  async thumb(machine: string, id: string): Promise<{ data: Buffer; type: string } | null> {
    if (!AssetId.safeParse(id).success) return null
    const file = this.#thumbFile(machine, id)
    try {
      const [type, data] = [readFileSync(`${file}.type`, 'utf8'), readFileSync(file)]
      return { data, type }
    } catch {}
    if (!this.#host.available) return null
    const fetching = { machine, id, lapsed: false }
    this.#fetching.add(fetching)
    const reply = await this.#ask(machine, { op: 'thumb', id }).finally(() => this.#fetching.delete(fetching))
    const answer = reply.machines[0]
    const thumb = (answer?.result as { thumb?: { data: string; type: string } | null } | undefined)?.thumb
    if (!answer?.ok || !thumb || fetching.lapsed) return null
    const data = Buffer.from(thumb.data, 'base64')
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, data)
    writeFileSync(`${file}.type`, thumb.type)
    return { data, type: thumb.type }
  }

  #previewFile(machine: string, id: string) {
    return path.join(this.#dir, 'previews', encodeURIComponent(machine), `${encodeURIComponent(id)}.mp4`)
  }

  previewFile(machine: string, id: string) {
    const file = this.#previewFile(machine, id)
    return existsSync(file) ? file : null
  }

  #previewStatus(meta: { media: 'video' | 'audio'; seconds: number | null }, duration: number | null) {
    const cut = duration !== null && duration > REMOTE_PREVIEW_SECONDS
    return { state: 'ready', media: meta.media, seconds: meta.seconds, cut } satisfies RemotePreviewStatus
  }

  preview(machine: string, id: string, duration: number | null): Promise<RemotePreviewStatus> {
    const key = `${machine}\n${id}`
    let running = this.#previews.get(key)
    if (!running) {
      running = this.#fetchPreview(machine, id, duration).finally(() => this.#previews.delete(key))
      this.#previews.set(key, running)
    }
    return running
  }

  async #fetchPreview(machine: string, id: string, duration: number | null): Promise<RemotePreviewStatus> {
    const file = this.#previewFile(machine, id)
    try {
      const meta = JSON.parse(readFileSync(`${file}.json`, 'utf8'))
      if (existsSync(file)) return this.#previewStatus(meta, duration)
    } catch {}
    const part = `${file}.part`
    const hash = createHash('sha256')
    let first: PreviewChunk | null = null
    let offset = 0
    let name = machine
    const fetching = { machine, id, lapsed: false }
    this.#fetching.add(fetching)
    try {
      await mkdir(path.dirname(file), { recursive: true })
      await rm(part, { force: true })
      for (;;) {
        const reply = await this.#ask(machine, { op: 'preview', id, offset })
        const answer = reply.machines[0]
        if (!answer) return { state: 'failed', reason: say().noMachine }
        name = remoteMachineLabel(answer)
        if (fetching.lapsed) return notShared(name)
        if (!answer.ok) return { state: 'failed', reason: say().cantReach(name, answer.error ?? '') }
        const result = answer.result as { preview?: PreviewAnswer; error?: string; code?: unknown } | undefined
        if (typeof result?.error === 'string') return refusal(result.error, result.code, name)
        const preview = result?.preview
        if (!preview) return { state: 'failed', reason: say().unknownRequest }
        if (preview.state === 'failed') return previewFailure(preview, name)
        if (preview.state !== 'ready') return preview
        if (first && (preview.sha256 !== first.sha256 || preview.size !== first.size))
          return { state: 'failed', reason: copyOf(remotePreviewCopy).changed }
        first ??= preview
        const data = Buffer.from(preview.data, 'base64')
        if (preview.offset !== offset || (!data.length && offset < preview.size))
          return { state: 'failed', reason: copyOf(remotePreviewCopy).changed }
        await appendFile(part, data)
        hash.update(data)
        offset += data.length
        if (offset >= preview.size) break
      }
      if (!first || hash.digest('hex') !== first.sha256)
        return { state: 'failed', reason: copyOf(remotePreviewCopy).changed }
      if (fetching.lapsed) return notShared(name)
      const meta = { media: first.media, seconds: first.seconds }
      writeFileSync(`${file}.json`, JSON.stringify(meta))
      renameSync(part, file)
      return this.#previewStatus(meta, duration)
    } catch (error) {
      if (fetching.lapsed) return notShared(name)
      throw error
    } finally {
      this.#fetching.delete(fetching)
      await rm(part, { force: true })
    }
  }

  async #one(ref: string, request: Record<string, unknown>) {
    const parsed = parseRemoteRef(ref)
    if (!parsed) return { error: say().badRef(ref) }
    const reply = await this.#ask(parsed.machine, { ...request, id: parsed.id })
    const answer = reply.machines[0]
    if (!answer) return { error: say().noMachine }
    const name = remoteMachineLabel(answer)
    if (!answer.ok) return { error: say().cantReach(name, answer.error ?? '') }
    const result = answer.result as Record<string, unknown> | undefined
    if (typeof result?.error === 'string') return { error: refusal(result.error, result.code, name).reason }
    return { name, result: result ?? {} }
  }

  async get(ref: string) {
    return this.#one(ref, { op: 'get' })
  }

  async tool(ref: string, name: string, args: Record<string, unknown>): Promise<CallToolResult> {
    const answer = await this.#one(ref, { op: 'tool', name, arguments: args })
    if ('error' in answer) return { content: [{ type: 'text', text: answer.error as string }], isError: true }
    if (answer.result.pending === true)
      return { content: [{ type: 'text', text: say().stillWorking(answer.name) }], isError: true }
    const result = answer.result.result as CallToolResult | undefined
    if (!result?.content) return { content: [{ type: 'text', text: say().unknownRequest }], isError: true }
    return {
      ...result,
      content: [{ type: 'text', text: say().doneOn(answer.name) }, ...result.content],
    }
  }
}
