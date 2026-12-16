import { PLUGIN_WORK_KINDS, type PluginWork, type PluginWorkKind } from '@dfs/contracts'

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export function isWriteMethod(method: string | undefined) {
  return !READ_METHODS.has((method ?? 'GET').toUpperCase())
}

export type WorkSource = () => readonly PluginWorkKind[]

export class WorkTracker {
  readonly #counts = new Map<PluginWorkKind, number>()
  readonly #sources = new Set<WorkSource>()

  begin(kind: PluginWorkKind) {
    this.#counts.set(kind, (this.#counts.get(kind) ?? 0) + 1)
    let done = false
    return () => {
      if (done) return
      done = true
      const left = (this.#counts.get(kind) ?? 1) - 1
      if (left > 0) this.#counts.set(kind, left)
      else this.#counts.delete(kind)
    }
  }

  async run<T>(kind: PluginWorkKind, work: () => Promise<T>): Promise<T> {
    const done = this.begin(kind)
    try {
      return await work()
    } finally {
      done()
    }
  }

  add(source: WorkSource) {
    this.#sources.add(source)
    return () => this.#sources.delete(source)
  }

  kinds(): PluginWorkKind[] {
    const found = new Set<PluginWorkKind>(this.#counts.keys())
    for (const source of this.#sources) {
      try {
        for (const kind of source()) found.add(kind)
      } catch {
        found.add('write')
      }
    }
    return PLUGIN_WORK_KINDS.filter((kind) => found.has(kind))
  }

  writes(workPath: string) {
    return async (c: { req: { method: string; path: string } }, next: () => Promise<void>) => {
      if (!isWriteMethod(c.req.method) || c.req.path.endsWith(workPath)) return next()
      const done = this.begin('write')
      try {
        await next()
      } finally {
        done()
      }
    }
  }

  route() {
    return (): Response => Response.json({ kinds: this.kinds() } satisfies PluginWork)
  }
}

export function recentlyActive(times: Iterable<number>, now: number, windowMs: number) {
  for (const at of times) if (now - at < windowMs) return true
  return false
}
