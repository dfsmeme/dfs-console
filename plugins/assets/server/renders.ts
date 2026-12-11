import { mkdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import type { AssetBrief, StoreRenderRequest, StoreRenderResponse } from '@dfs/contracts'
import { copyOf } from '@dfs/contracts'
import { rendersCopy } from './copy/renders.ts'
import { storageCopy } from './copy/storage.ts'
import { randomId } from './hash.ts'
import { copyHashing } from './importer.ts'
import type { Ingest } from './ingest.ts'
import type { Library } from './library.ts'
import { isMovingError, STORAGE_MOVING, type StorageGate } from './storage.ts'

export interface RenderStoreOptions {
  gate: StorageGate
  ingest: Ingest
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
  const { gate, ingest, library } = options
  if (!path.isAbsolute(request.file)) return { ok: false, reason: 'missing', error: copyOf(rendersCopy).needAbsolute }
  let size: number
  try {
    const info = await stat(request.file)
    if (!info.isFile()) return { ok: false, reason: 'missing', error: copyOf(rendersCopy).notFile(request.file) }
    size = info.size
  } catch {
    return { ok: false, reason: 'missing', error: copyOf(rendersCopy).missing(request.file) }
  }
  if (gate.moving) return { ok: false, reason: 'moving', error: STORAGE_MOVING() }
  try {
    const result = await gate.write(
      async (root, signal) => {
        const tempKey = `imports/${randomId('tmp')}.part`
        const temp = path.join(root, ...tempKey.split('/'))
        await mkdir(path.dirname(temp), { recursive: true })
        let hash: string
        try {
          hash = await copyHashing(request.file, temp, signal, () => {})
        } catch (error) {
          await rm(temp, { force: true })
          throw error
        }
        return ingest.commit(root, {
          tempKey,
          hash,
          name: request.name,
          size,
          projectId,
          sourcePath: request.file,
          relativePath: null,
          kind: 'render',
        })
      },
      { abortable: true, label: copyOf(storageCopy).render },
    )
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
