import { createHash } from 'node:crypto'
import type { Dirent } from 'node:fs'
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { deserialize, serialize } from 'node:v8'

export const QUIET_MS = 15_000
export const FIRST_BUILD_WAIT_MS = 8_000
const KEPT_BUILDS = 2
const SIGNATURE_BATCH = 64

export type BundleFiles = ReadonlyMap<string, Uint8Array<ArrayBuffer>>

export interface KeptBundle {
  signature: string
  files: BundleFiles
}

interface Bundle extends KeptBundle {
  id: string
}

export interface DevBundleEnv {
  signature: () => Promise<string>
  build: () => Promise<BundleFiles>
  load: () => Promise<KeptBundle | null>
  save: (bundle: KeptBundle) => Promise<void>
  failed: (error: Error) => void
  schedule: (run: () => void, ms: number) => () => void
}

export class DevBundle {
  #env: DevBundleEnv
  #builds: Bundle[] = []
  #changes = 0
  #building: Promise<void> | null = null
  #cancel: (() => void) | null = null
  #closed = false

  constructor(env: DevBundleEnv) {
    this.#env = env
  }

  start() {
    this.#building ??= this.#build().finally(() => {
      this.#building = null
    })
    return this.#building
  }

  changed() {
    if (this.#closed) return
    this.#changes += 1
    this.#cancel?.()
    this.#cancel = this.#env.schedule(() => {
      this.#cancel = null
      if (this.#building) this.changed()
      else void this.start()
    }, QUIET_MS)
  }

  async current(): Promise<Bundle | null> {
    if (!this.#builds.length && this.#building) await Promise.race([this.#building, this.#waited()])
    const latest = this.#builds[0]
    if (!latest || this.#cancel) return null
    const signature = await this.#env.signature().catch(() => null)
    if (signature === latest.signature && latest === this.#builds[0] && !this.#cancel) return latest
    if (signature !== latest.signature && !this.#cancel) this.changed()
    return null
  }

  file(name: string) {
    for (const { files } of this.#builds) {
      const found = files.get(name)
      if (found) return found
    }
    return null
  }

  close() {
    this.#closed = true
    this.#cancel?.()
    this.#cancel = null
  }

  #waited() {
    return new Promise<void>((resolve) => {
      this.#env.schedule(resolve, FIRST_BUILD_WAIT_MS)
    })
  }

  async #build() {
    const changes = this.#changes
    try {
      const signature = await this.#env.signature()
      const kept = this.#builds.length ? null : await this.#env.load().catch(() => null)
      if (kept?.signature === signature && changes === this.#changes) {
        this.#builds = [{ ...kept, id: signature }]
        return
      }
      const files = await this.#env.build()
      if (this.#closed || changes !== this.#changes) return
      if (signature !== (await this.#env.signature())) {
        this.changed()
        return
      }
      this.#builds = [{ id: signature, signature, files }, ...this.#builds].slice(0, KEPT_BUILDS)
      void this.#env.save({ signature, files }).catch(() => {})
    } catch (error) {
      if (!this.#closed) this.#env.failed(error as Error)
    }
  }
}

async function filesUnder(source: string): Promise<string[]> {
  const entries: Dirent[] = await readdir(source, { recursive: true, withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOTDIR') return []
      throw error
    },
  )
  if (!entries.length) return [source]
  return entries.filter((entry) => !entry.isDirectory()).map((entry) => path.join(entry.parentPath, entry.name))
}

export async function sourceSignature(sources: readonly string[]) {
  const files = (await Promise.all(sources.map(filesUnder))).flat().sort()
  const hash = createHash('sha256')
  for (let at = 0; at < files.length; at += SIGNATURE_BATCH) {
    const batch = files.slice(at, at + SIGNATURE_BATCH)
    const stats = await Promise.all(batch.map((file) => stat(file)))
    for (const [index, { size, mtimeMs, ctimeMs }] of stats.entries())
      hash.update(`${batch[index]}\n${size}\n${mtimeMs}\n${ctimeMs}\n`)
  }
  return hash.digest('hex')
}

export async function loadBundle(file: string): Promise<KeptBundle | null> {
  const kept = deserialize(await readFile(file)) as Partial<KeptBundle> | null
  return typeof kept?.signature === 'string' && kept.files instanceof Map && kept.files.has('index.html')
    ? { signature: kept.signature, files: kept.files }
    : null
}

export async function saveBundle(file: string, bundle: KeptBundle) {
  const part = `${file}.part`
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(part, serialize(bundle))
  await rename(part, file)
}
