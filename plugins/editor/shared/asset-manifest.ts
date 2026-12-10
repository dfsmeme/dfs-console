import { ASSET_MANIFEST_FILE } from '@dfs/contracts'
import type { ProjectAssetEntry, ProjectAssetsState } from './api.ts'

export const ASSET_MANIFEST_PATH = ASSET_MANIFEST_FILE
export const LEGACY_ASSET_MANIFEST_PATH = 'remotion/src/assets.json'

export function assetPublicPath(publicDir: string | null, repoPath: string) {
  if (publicDir === null) return null
  const prefix = publicDir && publicDir !== '.' ? `${publicDir.replace(/\/+$/, '')}/` : ''
  return repoPath.startsWith(prefix) && repoPath.length > prefix.length ? repoPath.slice(prefix.length) : null
}

export function stateForPublicDir(state: ProjectAssetsState, publicDir: string | null): ProjectAssetsState {
  const entries = state.entries.map(
    (entry): ProjectAssetEntry => ({ ...entry, publicPath: assetPublicPath(publicDir, entry.path) }),
  )
  return { ...state, publicDir, entries }
}
