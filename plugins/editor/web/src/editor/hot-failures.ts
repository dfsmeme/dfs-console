import { useSyncExternalStore } from 'react'
import { appUrl } from '@/lib/app-url'
import { importModule } from '@/remotion/load-root'
import { type ErrorLocation, locateError } from './error-location'

export const HOT_UPDATE_EVENT = 'dfs:hot-update'
export const HOT_PRUNE_EVENT = 'dfs:hot-prune'

export interface HotUpdate {
  type: string
  path: string
  acceptedPath: string
  timestamp: number
  explicitImportRequired?: boolean
}

export interface HotFailure {
  path: string
  message: string
  stack: string | null
  location: ErrorLocation | null
}

export const RECHECK_DELAY_MS = 400
const LOADED = 200
const GONE = 404

export function servedStatus(status: number, contentType: string | null) {
  return status === LOADED && contentType?.includes('text/html') ? GONE : status
}

async function moduleStatus(url: string) {
  const res = await fetch(url, { cache: 'no-store' })
  await res.body?.cancel()
  return servedStatus(res.status, res.headers.get('content-type'))
}

const ID_PREFIX = '/@id/'
const NULL_BYTE_PLACEHOLDER = '__x00__'

function browserPath(moduleUrl: string) {
  if (moduleUrl.startsWith('.') || moduleUrl.startsWith('/')) return moduleUrl
  return `${ID_PREFIX}${moduleUrl.replace('\0', NULL_BYTE_PLACEHOLDER)}`
}

export function updateUrl(base: string, update: Pick<HotUpdate, 'acceptedPath' | 'explicitImportRequired'>, t: number) {
  const [path = '', query] = update.acceptedPath.split('?')
  const url = browserPath(`${path}?${update.explicitImportRequired ? 'import&' : ''}t=${t}${query ? `&${query}` : ''}`)
  return `${base.replace(/\/$/, '')}${url.startsWith('/') ? url : `/${url}`}`
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message || String(error) : String(error)
}

export interface HotFailureOptions {
  base: string
  repoDir: () => string | null
  load: (url: string) => Promise<unknown>
  status?: (url: string) => Promise<number | null>
  reload: () => void
  now?: () => number
  locate?: (error: unknown, repoDir: string) => Promise<ErrorLocation | null>
}

export class HotFailures {
  readonly #options: HotFailureOptions
  #failed = new Map<string, HotUpdate>()
  #snapshot: HotFailure[] = []
  readonly #listeners = new Set<() => void>()
  #checking: Promise<void> | null = null
  #again = false

  constructor(options: HotFailureOptions) {
    this.#options = options
  }

  get failures() {
    return this.#snapshot
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  getSnapshot = () => this.#snapshot

  async #describe(entries: { update: HotUpdate; error: unknown }[]) {
    const repoDir = this.#options.repoDir()
    const locate = this.#options.locate ?? locateError
    const next = await Promise.all(
      entries.map(async ({ update, error }) => ({
        path: update.acceptedPath,
        message: messageOf(error),
        stack: error instanceof Error ? (error.stack ?? null) : null,
        location: repoDir ? await locate(error, repoDir).catch(() => null) : null,
      })),
    )
    const seen = new Set<string>()
    this.#snapshot = next.filter((failure) => {
      const where = failure.location ? `${failure.location.file}:${failure.location.line}` : failure.path
      const key = `${where}\n${failure.message}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    for (const listener of this.#listeners) listener()
  }

  async #tryAll(updates: readonly HotUpdate[], fresh: boolean) {
    const now = this.#options.now ?? Date.now
    const status = this.#options.status ?? moduleStatus
    const results = await Promise.all(
      updates.map(async (update) => {
        const url = updateUrl(this.#options.base, update, fresh ? now() : update.timestamp)
        try {
          await this.#options.load(url)
          return null
        } catch (error) {
          return { update, error, status: await status(url).catch(() => null) }
        }
      }),
    )
    return results.filter((entry) => entry !== null)
  }

  async afterUpdate(updates: readonly HotUpdate[]) {
    const had = this.#failed.size > 0
    const broken = (
      await this.#tryAll(
        updates.filter((update) => update.type === 'js-update'),
        false,
      )
    ).filter((entry) => entry.status === LOADED)
    for (const { update } of broken) this.#failed.set(update.acceptedPath, update)
    if (had) return this.recheck()
    if (broken.length) await this.#describe(broken)
  }

  #timer: ReturnType<typeof setTimeout> | undefined

  scheduleRecheck(delayMs = RECHECK_DELAY_MS) {
    if (!this.#failed.size) return
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => void this.recheck(), delayMs)
  }

  recheck(): Promise<void> {
    if (!this.#failed.size) return Promise.resolve()
    if (this.#checking) {
      this.#again = true
      return this.#checking
    }
    this.#checking = (async () => {
      do {
        this.#again = false
        const tried = await this.#tryAll([...this.#failed.values()], true)
        for (const entry of tried) if (entry.status === GONE) this.#failed.delete(entry.update.acceptedPath)
        const broken = tried.filter((entry) => entry.status !== GONE)
        if (!broken.length) {
          this.#options.reload()
          return
        }
        await this.#describe(broken.filter((entry) => entry.status === LOADED))
      } while (this.#again)
    })().finally(() => {
      this.#checking = null
    })
    return this.#checking
  }
}

export function forwardHotEvents(hot: NonNullable<ImportMeta['hot']>, target: EventTarget = window) {
  hot.on('vite:beforeUpdate', (payload) => {
    const paths = [...new Set(payload.updates.flatMap((update) => [update.path, update.acceptedPath]))]
    const timestamp = payload.updates[0]?.timestamp ?? null
    target.dispatchEvent(new CustomEvent(HOT_UPDATE_EVENT, { detail: { timestamp, paths } }))
  })
  hot.on('vite:beforePrune', (payload) =>
    target.dispatchEvent(new CustomEvent(HOT_PRUNE_EVENT, { detail: { paths: payload.paths } })),
  )
}

export async function pruneUnreachable(
  read: () => Promise<unknown> = () =>
    fetch(appUrl('api/hot/unreachable'), { cache: 'no-store' }).then((res) => res.json()),
  target: EventTarget = window,
) {
  const answer = await read().catch(() => null)
  const paths = (answer as { paths?: unknown } | null)?.paths
  const list = Array.isArray(paths) ? paths.filter((entry): entry is string => typeof entry === 'string') : []
  if (list.length) target.dispatchEvent(new CustomEvent(HOT_PRUNE_EVENT, { detail: { paths: list } }))
  return list
}

let shared: HotFailures | null = null
let repoDirOf: string | null = null

export function watchHotFailures(repoDir: string) {
  repoDirOf = repoDir
  const hot = import.meta.hot
  if (shared || !hot) return shared
  const failures = new HotFailures({
    base: appUrl(''),
    repoDir: () => repoDirOf,
    load: importModule,
    reload: () => window.location.reload(),
  })
  forwardHotEvents(hot)
  hot.on('vite:afterUpdate', (payload) => {
    void failures.afterUpdate(payload.updates)
    void pruneUnreachable()
  })
  shared = failures
  return failures
}

export function scheduleHotRecheck() {
  shared?.scheduleRecheck()
}

const EMPTY: HotFailure[] = []
const none = () => () => {}

export function useHotFailures() {
  return useSyncExternalStore(shared?.subscribe ?? none, () => shared?.getSnapshot() ?? EMPTY)
}
