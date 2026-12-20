import { stat } from 'node:fs/promises'
import path from 'node:path'
import type { AssetBrief, StoreRenderRequest, StoreRenderResponse } from '@dfs/contracts'
import { copyOf, renderFileVersion } from '@dfs/contracts'
import { rendersCopy } from './copy/renders.ts'
import { storageCopy } from './copy/storage.ts'
import type { Ingest } from './ingest.ts'
import type { KnownFiles } from './known-files.ts'
import type { Library } from './library.ts'
import { openFile } from './open-file.ts'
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

export async function storeRender(
  options: RenderStoreOptions,
  projectId: string,
  request: StoreRenderRequest,
): Promise<StoreRenderResponse> {
  const { gate, library } = options
  if (!path.isAbsolute(request.file)) return { ok: false, reason: 'missing', error: copyOf(rendersCopy).needAbsolute }
  try {
    const info = await stat(request.file)
    if (!info.isFile()) return { ok: false, reason: 'missing', error: copyOf(rendersCopy).notFile(request.file) }
  } catch {
    return { ok: false, reason: 'missing', error: copyOf(rendersCopy).missing(request.file) }
  }
  if (gate.moving) return { ok: false, reason: 'moving', error: STORAGE_MOVING() }
  try {
    const result = await takeFile(options, {
      open: async () => {
        const source = await openFile(request.file)
        if (request.fileVersion === undefined || renderFileVersion(source.opened) === request.fileVersion) return source
        await source.close()
        throw new Error(copyOf(rendersCopy).goneWhileReading(request.file))
      },
      name: request.name,
      projectId,
      relativePath: null,
      kind: 'render',
      label: copyOf(storageCopy).render,
    })
    library.addRender(result.record.id, {
      projectId,
      round: request.round,
      composition: request.composition,
      note: request.note,
      renderedAt: request.renderedAt,
    })
    const asset = await options.briefOf(result.record.id)
    if (!asset) return { ok: false, reason: 'failed', error: copyOf(rendersCopy).readBackFailed }
    return { ok: true, asset, duplicate: result.duplicate }
  } catch (error) {
    if (isMovingError(error)) return { ok: false, reason: 'moving', error: STORAGE_MOVING() }
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOSPC') return { ok: false, reason: 'full', error: copyOf(rendersCopy).diskFull(gate.root) }
    if (code === 'ENOENT')
      return { ok: false, reason: 'missing', error: copyOf(rendersCopy).goneWhileReading(request.file) }
    return { ok: false, reason: 'failed', error: copyOf(rendersCopy).saveFailed(errorText(error)) }
  }
}
