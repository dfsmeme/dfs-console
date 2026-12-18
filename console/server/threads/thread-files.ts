import { mkdirSync } from 'node:fs'
import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { ASSET_THREAD_FILES_DIR, ASSETS_PLUGIN_ID, assetThreadFilesDir } from '@dfs/contracts'

export const THREAD_FILES_KEEP_MS = 7 * 24 * 60 * 60 * 1000

export interface ThreadFileState {
  archivedAt: number | null
}

export class ThreadFiles {
  readonly #root: string

  constructor(cacheDir: string) {
    this.#root = join(cacheDir, ASSETS_PLUGIN_ID)
  }

  dirFor(threadId: string) {
    const dir = assetThreadFilesDir(this.#root, threadId, join)
    if (!dir) return null
    try {
      mkdirSync(dir, { recursive: true })
      return dir
    } catch {
      return null
    }
  }

  async forget(threadId: string) {
    const dir = assetThreadFilesDir(this.#root, threadId, join)
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {})
  }

  async sweep(stateOf: (threadId: string) => ThreadFileState | null, now: number) {
    const names = await readdir(join(this.#root, ASSET_THREAD_FILES_DIR)).catch(() => [] as string[])
    for (const name of names) {
      const state = stateOf(name)
      if (!state || (state.archivedAt !== null && now - state.archivedAt >= THREAD_FILES_KEEP_MS))
        await this.forget(name)
    }
  }
}
