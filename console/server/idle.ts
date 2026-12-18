import { access, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { PluginWorkKind } from '@dfs/contracts'
import { IDLE_REASONS, type IdleReason, MAINTENANCE_QUIET_MS } from '@dfs/contracts/desktop'

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export function isWriteMethod(method: string | undefined) {
  return !READ_METHODS.has((method ?? 'GET').toUpperCase())
}

export interface PluginWorkAnswer {
  kinds: PluginWorkKind[]
  unanswered: number
}

export interface IdleSources {
  conversations: () => { running: number; waiting: number; queued: number }
  plugins: () => Promise<PluginWorkAnswer>
  transfers?: () => boolean
  climbs?: () => boolean
  storage?: () => boolean
  renders?: () => Promise<boolean>
  unsaved?: () => Promise<boolean>
  now?: () => number
  quietMs?: number
}

export class IdleCheck {
  readonly #sources: IdleSources
  readonly #now: () => number
  readonly #quietMs: number
  #lastActivity: number | null = null
  #writes = 0

  constructor(sources: IdleSources) {
    this.#sources = sources
    this.#now = sources.now ?? Date.now
    this.#quietMs = sources.quietMs ?? MAINTENANCE_QUIET_MS
  }

  get lastActivity() {
    return this.#lastActivity
  }

  get writing() {
    return this.#writes
  }

  touch() {
    this.#lastActivity = this.#now()
  }

  beginWrite() {
    this.touch()
    this.#writes++
    let done = false
    return () => {
      if (done) return
      done = true
      this.#writes--
      this.touch()
    }
  }

  async reasons(): Promise<IdleReason[]> {
    const found = new Set<IdleReason>()
    const sample = () => {
      const threads = this.#sources.conversations()
      if (this.#sources.transfers?.()) found.add('upload')
      if (threads.running || threads.waiting || threads.queued) found.add('turn')
      if (this.#writes > 0) found.add('write')
      if (this.#sources.climbs?.()) found.add('climb')
      if (this.#sources.storage?.()) found.add('storage')
    }
    sample()
    const [plugins, rendering, unsaved] = await Promise.all([
      this.#sources.plugins(),
      this.#sources.renders?.().catch(() => true) ?? false,
      this.#sources.unsaved?.().catch(() => true) ?? false,
    ])
    sample()
    if (rendering) found.add('render')
    if (unsaved) found.add('unsaved')
    for (const kind of plugins.kinds) found.add(kind)
    if (plugins.unanswered) found.add('plugin')
    if (this.#lastActivity !== null && this.#now() - this.#lastActivity < this.#quietMs) found.add('activity')
    return IDLE_REASONS.filter((reason) => found.has(reason))
  }
}

export async function rendersOutside(editorDataDir: string) {
  const projects = await readdir(editorDataDir).catch(() => [] as string[])
  const found = await Promise.all(
    projects.map((name) =>
      access(join(editorDataDir, name, 'renders', 'active.json')).then(
        () => true,
        () => false,
      ),
    ),
  )
  return found.some(Boolean)
}
