import { stat } from 'node:fs/promises'
import path from 'node:path'
import type { AssetBrief, MadeOrigin, StoreMadeRequest, StoreRenderRequest, StoreRenderResponse } from '@dfs/contracts'
import { copyOf, renderFileVersion } from '@dfs/contracts'
import type { AssetNotes } from './asset-notes.ts'
import { rendersCopy } from './copy/renders.ts'
import { storageCopy } from './copy/storage.ts'
import type { Ingest } from './ingest.ts'
import type { KnownFiles } from './known-files.ts'
import type { Library } from './library.ts'
import { type OpenFile, openFile } from './open-file.ts'
import { isMovingError, STORAGE_MOVING, type StorageGate } from './storage.ts'
import { takeFile } from './take-file.ts'

export interface RenderStoreOptions {
  gate: StorageGate
  ingest: Ingest
  known?: KnownFiles
  library: Library
  briefOf: (id: string) => Promise<AssetBrief | null>
}

function errorText(error: unknown) {
  return (error as Error).message || String(error)
}

interface StoreFile {
  file: string
  name: string
  kind: 'render' | 'other'
  label: string
  missing: string
  open: () => Promise<OpenFile>
  after: (assetId: string) => void | Promise<void>
}

async function storeFile(
  options: RenderStoreOptions,
  projectId: string,
  { file, name, kind, label, missing, open, after }: StoreFile,
): Promise<StoreRenderResponse> {
  const { gate } = options
  if (!path.isAbsolute(file)) return { ok: false, reason: 'missing', error: copyOf(rendersCopy).needAbsolute }
  try {
    const info = await stat(file)
    if (!info.isFile()) return { ok: false, reason: 'missing', error: copyOf(rendersCopy).notFile(file) }
  } catch {
    return { ok: false, reason: 'missing', error: missing }
  }
  if (gate.moving) return { ok: false, reason: 'moving', error: STORAGE_MOVING() }
  try {
    const result = await takeFile(options, { open, name, projectId, relativePath: null, kind, label })
    await after(result.record.id)
    const asset = await options.briefOf(result.record.id)
    if (!asset) return { ok: false, reason: 'failed', error: copyOf(rendersCopy).readBackFailed }
    return { ok: true, asset, duplicate: result.duplicate }
  } catch (error) {
    if (isMovingError(error)) return { ok: false, reason: 'moving', error: STORAGE_MOVING() }
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOSPC') return { ok: false, reason: 'full', error: copyOf(rendersCopy).diskFull(gate.root) }
    if (code === 'ENOENT') return { ok: false, reason: 'missing', error: copyOf(rendersCopy).goneWhileReading(file) }
    return { ok: false, reason: 'failed', error: copyOf(rendersCopy).saveFailed(errorText(error)) }
  }
}

export function storeRender(
  options: RenderStoreOptions,
  projectId: string,
  request: StoreRenderRequest,
): Promise<StoreRenderResponse> {
  return storeFile(options, projectId, {
    file: request.file,
    name: request.name,
    kind: 'render',
    label: copyOf(storageCopy).render,
    missing: copyOf(rendersCopy).missing(request.file),
    open: async () => {
      const source = await openFile(request.file)
      if (request.fileVersion === undefined || renderFileVersion(source.opened) === request.fileVersion) return source
      await source.close()
      throw new Error(copyOf(rendersCopy).goneWhileReading(request.file))
    },
    after: (assetId) =>
      options.library.addRender(assetId, {
        projectId,
        round: request.round,
        composition: request.composition,
        note: request.note,
        renderedAt: request.renderedAt,
      }),
  })
}

export function storeMade(
  options: RenderStoreOptions & { origins: AssetNotes<MadeOrigin> },
  projectId: string,
  request: StoreMadeRequest,
): Promise<StoreRenderResponse> {
  return storeFile(options, projectId, {
    file: request.file,
    name: request.name,
    kind: 'other',
    label: copyOf(storageCopy).made,
    missing: copyOf(rendersCopy).madeMissing(request.file),
    open: () => openFile(request.file),
    after: async (assetId) => {
      if (!(await options.origins.read(assetId))) await options.origins.save(assetId, request.made)
    },
  })
}
