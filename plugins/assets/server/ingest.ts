import { lstat, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { type AssetKind, copyOf, newAssetId } from '@dfs/contracts'
import { sourceCopy } from '../shared/copy/sources.ts'
import { ingestCopy } from './copy/ingest.ts'
import { fileKeyFor, sha256Text } from './hash.ts'
import { type AssetRecord, cleanName, type Library } from './library.ts'
import type { Origin } from './offline-index.ts'
import { fingerprint } from './open-file.ts'
import { EMPTY_INFO, extensionOf, ffprobe, guessKind, mediaClassOf, mimeOf, type Prober } from './probe.ts'
import { type freeBytes, PlacementError, placeNewFile } from './storage.ts'

export interface IngestInput {
  tempKey: string
  hash: string
  name: string
  projectId: string | null
  sourcePath: string | null
  relativePath: string | null
  offline?: Origin
  free?: typeof freeBytes
  availableOnly?: boolean
  sourceRoot?: string
  folderPath?: string | null
  kind?: AssetKind
}

export interface IngestResult {
  record: AssetRecord
  duplicate: boolean
}

export interface IngestOptions {
  library: Library
  probe?: Prober
  now?: () => number
  onAdded?: (record: AssetRecord) => void
}

function keyPath(root: string, key: string) {
  return path.join(root, ...key.split('/'))
}

type Incoming = Pick<IngestInput, 'hash' | 'projectId' | 'folderPath' | 'sourceRoot' | 'availableOnly' | 'offline'> & {
  name?: string
}

function locationOf(input: Incoming) {
  const root = input.sourceRoot ?? ''
  const path = input.folderPath ?? input.name
  return path ? { source: root ? sha256Text(root) : 'device', root, path } : undefined
}

export class Ingest {
  readonly #library: Library
  readonly #probe: Prober
  readonly #now: () => number
  readonly #onAdded: (record: AssetRecord) => void

  constructor(options: IngestOptions) {
    this.#library = options.library
    this.#probe = options.probe ?? ffprobe
    this.#now = options.now ?? Date.now
    this.#onAdded = options.onAdded ?? (() => {})
  }

  #use(existing: AssetRecord, input: Incoming) {
    if (!input.offline) this.#library.retain(existing.id)
    if (input.projectId) this.#library.linkProject(existing.id, input.projectId, input.availableOnly)
    const location = locationOf(input)
    if (location) this.#library.rememberLocation(existing.id, location)
    return existing
  }

  async adopt(
    root: string,
    input: Incoming,
    size: number,
    signal: AbortSignal,
    options?: { current: () => boolean | Promise<boolean> },
  ) {
    const existing = this.#library.byHash(input.hash)
    if (!existing || existing.preservation === 'external' || existing.size !== size) return null
    if ((await this.#library.files.stored(root, existing, signal).catch(() => null)) !== 'ready') return null
    if (options && !(await options.current())) return null
    if (signal.aborted || !this.#library.get(existing.id)) return null
    return this.#use(existing, input)
  }

  readonly #pending = new Map<string, Promise<IngestResult>>()

  async commit(root: string, input: IngestInput): Promise<IngestResult> {
    while (this.#pending.has(input.hash)) await this.#pending.get(input.hash)?.catch(() => {})
    const work = this.#commit(root, input).finally(() => this.#pending.delete(input.hash))
    this.#pending.set(input.hash, work)
    return work
  }

  async #commit(root: string, input: IngestInput): Promise<IngestResult> {
    const temp = keyPath(root, input.tempKey)
    const { size } = await stat(temp)
    const existing = this.#library.byHash(input.hash)
    if (existing) {
      const current = { ...existing, size }
      const state = await this.#library.files.stored(root, current)
      const file = keyPath(root, existing.fileKey)
      if (state === 'conflict') throw new PlacementError('EEXIST')
      if (state === 'missing') {
        await placeNewFile(temp, file, input.hash, input.free)
        if ((await this.#library.files.stored(root, current)) !== 'ready') throw new Error(copyOf(sourceCopy).changed)
      } else await rm(temp, { force: true })
      if (existing.size !== size) this.#library.correctSize(existing.id, size)
      if (existing.preservation === 'external')
        this.#library.preserve(existing.id, input.offline ? 'protected' : 'archived')
      if (input.offline && state === 'missing')
        this.#library.restored(
          existing.id,
          fingerprint(await lstat(file, { bigint: true })),
          JSON.stringify(input.offline),
        )
      const record = this.#library.get(existing.id)
      if (!record) throw new Error(copyOf(sourceCopy).stale)
      return { record: this.#use(record, input), duplicate: state === 'ready' }
    }
    const ext = extensionOf(input.offline ? `file${input.offline.ext}` : input.name)
    const fileKey = fileKeyFor(input.hash, ext)
    const dest = keyPath(root, fileKey)
    await placeNewFile(temp, dest, input.hash, input.free)
    const info = await this.#probe(dest)
    const media = mediaClassOf(ext, info)
    const now = this.#now()
    const guessed = guessKind(input.name, input.relativePath ?? input.folderPath ?? null, info, media)
    const record: AssetRecord = {
      id: newAssetId(now),
      hash: input.hash,
      name: cleanName(input.name) || copyOf(ingestCopy).defaultName(ext),
      kind: input.kind ?? guessed,
      guessedKind: guessed,
      fileKey,
      ext,
      mimeType: mimeOf(ext),
      media,
      size,
      duration: media === 'video' || media === 'audio' ? (info?.duration ?? null) : null,
      width: media === 'video' || media === 'image' ? (info?.width ?? null) : null,
      height: media === 'video' || media === 'image' ? (info?.height ?? null) : null,
      info: info ?? EMPTY_INFO,
      projectId: input.availableOnly ? null : input.projectId,
      sourcePath: input.sourcePath,
      folderPath: input.folderPath ?? null,
      uploadedAt: now,
      updatedAt: now,
    }
    const cache = input.offline
      ? { stamp: fingerprint(await lstat(dest, { bigint: true })), origin: JSON.stringify(input.offline) }
      : undefined
    this.#library.insert(record, locationOf(input), input.availableOnly ? input.projectId : null, cache)
    this.#onAdded(record)
    return { record, duplicate: false }
  }
}
