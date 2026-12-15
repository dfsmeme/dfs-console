import { mkdir, rename, rm } from 'node:fs/promises'
import path from 'node:path'
import { type AssetKind, copyOf, newAssetId } from '@dfs/contracts'
import { ingestCopy } from './copy/ingest.ts'
import { fileKeyFor } from './hash.ts'
import { type AssetRecord, cleanName, type Library } from './library.ts'
import { EMPTY_INFO, extensionOf, ffprobe, guessKind, mediaClassOf, mimeOf, type Prober } from './probe.ts'

export interface IngestInput {
  tempKey: string
  hash: string
  name: string
  size: number
  projectId: string | null
  sourcePath: string | null
  relativePath: string | null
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

  #duplicate(root: string, input: IngestInput, existing: AssetRecord): Promise<IngestResult> {
    if (input.projectId) this.#library.linkProject(existing.id, input.projectId)
    if (input.folderPath) this.#library.keepFolderPath(existing.id, input.folderPath)
    return rm(keyPath(root, input.tempKey), { force: true }).then(() => ({ record: existing, duplicate: true }))
  }

  adopt(input: { hash: string; projectId: string | null; folderPath: string | null }) {
    const existing = this.#library.byHash(input.hash)
    if (!existing) return null
    if (input.projectId) this.#library.linkProject(existing.id, input.projectId)
    if (input.folderPath) this.#library.keepFolderPath(existing.id, input.folderPath)
    return existing
  }

  async commit(root: string, input: IngestInput): Promise<IngestResult> {
    const existing = this.#library.byHash(input.hash)
    if (existing) return this.#duplicate(root, input, existing)
    const ext = extensionOf(input.name)
    const fileKey = fileKeyFor(input.hash, ext)
    const dest = keyPath(root, fileKey)
    await mkdir(path.dirname(dest), { recursive: true })
    await rename(keyPath(root, input.tempKey), dest)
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
      size: input.size,
      duration: media === 'video' || media === 'audio' ? (info?.duration ?? null) : null,
      width: media === 'video' || media === 'image' ? (info?.width ?? null) : null,
      height: media === 'video' || media === 'image' ? (info?.height ?? null) : null,
      info: info ?? EMPTY_INFO,
      projectId: input.projectId,
      sourcePath: input.sourcePath,
      folderPath: input.folderPath ?? null,
      uploadedAt: now,
      updatedAt: now,
    }
    try {
      this.#library.insert(record)
    } catch (error) {
      const raced = this.#library.byHash(input.hash)
      if (raced) return this.#duplicate(root, input, raced)
      throw error
    }
    this.#onAdded(record)
    return { record, duplicate: false }
  }
}
