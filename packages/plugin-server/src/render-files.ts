import { readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'
import {
  ENGINES,
  type Engine,
  type EngineProject,
  normalEngineDir,
  ProjectId,
  RenderName,
  ROOT_ENGINE_DIR,
} from '@dfs/contracts'
import { projectIdFrom } from './project-files.ts'

export interface RenderMarker {
  projectId?: string | null
  id: string
  name: string
  pid?: number | null
  startTicks?: string | null
  engine?: string
  dir?: string
  out: string
  part?: string
  workDir: string
}

export function renderPart(out: string, id: string) {
  return path.join(path.dirname(out), `.${id}.part.mp4`)
}

export function renderTarget(marker: RenderMarker, repo: string, cache?: string): EngineProject | null {
  try {
    const engine = marker.engine ?? 'remotion'
    const dir = marker.dir ?? (path.relative(repo, path.dirname(path.dirname(marker.out))) || ROOT_ENGINE_DIR)
    const output = path.join(repo, dir, 'out')
    if (
      !ENGINES.includes(engine as Engine) ||
      normalEngineDir(dir) !== dir ||
      typeof marker.id !== 'string' ||
      !/^rnd_[a-z0-9]+$/.test(marker.id) ||
      !RenderName.safeParse(marker.name).success ||
      (cache && marker.workDir !== path.join(cache, 'renders', marker.id)) ||
      marker.out !== path.join(output, `${marker.name}.mp4`) ||
      (marker.part !== undefined &&
        marker.part !== renderPart(marker.out, marker.id) &&
        marker.part !== path.join(output, `.${marker.name}.part.mp4`)) ||
      (cache && realpathSync(output) !== output)
    )
      return null
    return { engine: engine as Engine, dir }
  } catch {
    return null
  }
}

function read<T>(dir: string, name: string): T | null {
  try {
    const value = JSON.parse(readFileSync(path.join(dir, name), 'utf8'))
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(name)
    return value
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

interface RenderHistory {
  projectId?: string | null
  version: number
  records: unknown[]
  legacy?: unknown[]
}

function readRenderFiles(dataDir: string) {
  const dir = path.join(dataDir, 'renders')
  try {
    const active = read<RenderMarker>(dir, 'active.json')
    const storing = read<RenderMarker>(dir, 'storing.json')
    const history = read<RenderHistory>(dir, 'records.json')
    if (
      history &&
      (history.version !== 1 ||
        !Array.isArray(history.records) ||
        (history.legacy !== undefined && !Array.isArray(history.legacy)))
    )
      return null
    const files = [active, storing, history].filter((file) => file !== null)
    const owners = files.map((file) => file.projectId).filter((id) => id !== undefined)
    return { dir, active, storing, history, owners, empty: !files.length }
  } catch {
    return null
  }
}

type RenderFiles = NonNullable<ReturnType<typeof readRenderFiles>>

function belongsTo(files: RenderFiles, projectId: string | null) {
  return files.empty || (files.owners.length ? files.owners.every((id) => id === projectId) : projectId === null)
}

function logName(row: unknown) {
  const id = (row as { id?: unknown } | null)?.id
  return typeof id === 'string' && /^rnd_[a-z0-9]+$/.test(id) ? `${id}.log` : null
}

export function renderDeletion(dataDir: string, projectId: string) {
  const files = readRenderFiles(dataDir)
  if (!files || !belongsTo(files, projectId)) return 'keep'
  const { history, active, storing } = files
  if (history && history.projectId !== projectId) return 'keep'
  if (!history?.legacy?.length) return 'all'
  if (active || storing) return 'keep'
  const kept = new Set(history.legacy.map(logName))
  const logs = history.records.map(logName).filter((name): name is string => !!name && !kept.has(name))
  return { logs, legacy: history.legacy }
}

export function activeRender(dataDir: string, repo: string, projectId: string) {
  const files = readRenderFiles(dataDir)
  const active = files && belongsTo(files, projectId) ? files.active : null
  return active && renderTarget(active, repo) ? active : null
}

function markedRecord(row: unknown, files: RenderFiles, repo: string) {
  const record = row as Partial<RenderMarker>
  return [files.active, files.storing].some(
    (marker) =>
      marker &&
      marker.id === record?.id &&
      marker.name === record.name &&
      typeof record.out === 'string' &&
      path.resolve(repo, record.out) === marker.out,
  )
}

export function renderFiles(dataDir: string, cacheDir: string, repo: string, projectId: string | null) {
  if (projectIdFrom('/', repo) !== projectId) return null
  const suffix = projectId ? `-${ProjectId.parse(projectId)}` : '-standalone'
  const base = readRenderFiles(dataDir)
  const separate = readRenderFiles(dataDir + suffix)
  const original = !!base && !!separate?.empty && belongsTo(base, projectId)
  const files = original ? base : separate
  if (!files || !belongsTo(files, projectId)) return null
  const cache = original ? cacheDir : cacheDir + suffix
  const { active, storing, history } = files
  const target = active && renderTarget(active, repo, cache)
  if ((active && !target) || (storing && !renderTarget(storing, repo, cache))) return null
  let legacy = base?.history?.legacy ?? []
  if (projectId && base?.history && base.history.projectId === undefined) {
    legacy = []
    const marked = []
    for (const row of base.history.records) {
      if (markedRecord(row, base, repo)) marked.push(row)
      else legacy.push(row)
    }
    base.history.records = marked
  }
  return {
    dir: files.dir,
    cache,
    history,
    original,
    legacy,
    active: active && target ? { ...active, ...target } : null,
    storing,
  }
}
