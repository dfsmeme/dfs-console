import { statSync } from 'node:fs'
import path from 'node:path'
import {
  type AssetPlace,
  type AssetPlacesResponse,
  type EngineProject,
  engineProjectPath,
  ROOT_ENGINE_DIR,
} from '@dfs/contracts'
import type { AssetTarget } from './project-assets.ts'
import { describeRepo } from './repo.ts'

export const HYPERFRAMES_ASSET_DIR = 'assets'

function relativeDir(repoDir: string, dir: string) {
  const rel = path.relative(repoDir, dir).split(path.sep).join('/')
  return rel.startsWith('..') || path.isAbsolute(rel) ? null : rel
}

export function remotionPublicDir(repoDir: string, dir: string) {
  const described = describeRepo(repoDir, dir)
  const fromConfig = described.ok ? relativeDir(described.layout.repoDir, described.layout.publicDir) : null
  return fromConfig ?? engineProjectPath(dir, 'public')
}

export function assetPlaceOf(repoDir: string, project: EngineProject): AssetPlace {
  const folder =
    project.engine === 'remotion'
      ? remotionPublicDir(repoDir, project.dir)
      : engineProjectPath(project.dir, HYPERFRAMES_ASSET_DIR)
  return { engine: project.engine, dir: project.dir, folder }
}

export function assetTargetOf(place: AssetPlace): AssetTarget {
  const root = place.engine === 'remotion' ? place.folder : place.dir === ROOT_ENGINE_DIR ? '' : place.dir
  return { root, folder: place.folder }
}

export function assetPlaces(
  repoDir: string,
  project: EngineProject | null,
  taken: readonly string[],
  device: number | null = null,
): AssetPlacesResponse {
  return {
    places: project ? [assetPlaceOf(repoDir, project)] : [],
    current: project?.dir ?? null,
    taken: [...taken],
    device,
  }
}

export function repoDevice(repoDir: string) {
  try {
    return statSync(repoDir).dev
  } catch {
    return null
  }
}
