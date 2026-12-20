import { lstat, rm } from 'node:fs/promises'
import { copyOf, type RemoveProjectAssetRequest, type RemoveProjectAssetResponse } from '@dfs/contracts'
import { ASSET_MANIFEST_PATH } from '../shared/asset-manifest.ts'
import { writeAtomically } from './atomic-write.ts'
import { projectAssetRemoveCopy } from './copy/project-asset-remove.ts'
import type { ManifestRead } from './project-assets.ts'
import { repoFilePath } from './pull.ts'

export interface RemovalSource {
  repoDir: string
  read: () => Promise<ManifestRead>
  busy: (path: string) => boolean
  unchanged: (path: string, assetId: string) => Promise<boolean>
}

function isEntry(value: unknown, request: RemoveProjectAssetRequest) {
  if (typeof value !== 'object' || value === null) return false
  const row = value as { id?: unknown; path?: unknown }
  return row.id === request.assetId && row.path === request.path
}

export async function removeProjectAsset(
  source: RemovalSource,
  request: RemoveProjectAssetRequest,
): Promise<RemoveProjectAssetResponse> {
  const fail = (error: string) => ({ ok: false as const, error })
  const copy = copyOf(projectAssetRemoveCopy)
  const read = await source.read()
  if (read.kind !== 'ok') return fail(read.reason)
  const rows = Array.isArray(read.raw?.assets) ? read.raw.assets : []
  const left = rows.filter((row) => !isEntry(row, request))
  if (left.length === rows.length) return fail(copy.notListed(request.path))
  if (source.busy(request.path)) return fail(copy.pulling(request.path))
  const file = repoFilePath(source.repoDir, request.path)
  const info = await lstat(file, { bigint: true }).catch(() => null)
  const manifest = `${JSON.stringify({ ...read.raw, assets: left }, null, 2)}\n`
  try {
    await writeAtomically(repoFilePath(source.repoDir, ASSET_MANIFEST_PATH), manifest)
  } catch (error) {
    return fail(copy.writeFailed((error as Error).message))
  }
  if (!info) return { ok: true, path: request.path, file: 'missing' }
  const owned = info.isFile() && (await source.unchanged(request.path, request.assetId).catch(() => false))
  const now = await lstat(file, { bigint: true }).catch(() => null)
  if (!owned || !now || now.dev !== info.dev || now.ino !== info.ino || now.ctimeNs !== info.ctimeNs)
    return { ok: true, path: request.path, file: 'kept' }
  try {
    await rm(file)
  } catch (error) {
    return fail(copy.fileFailed(request.path, (error as Error).message))
  }
  return { ok: true, path: request.path, file: 'deleted' }
}
