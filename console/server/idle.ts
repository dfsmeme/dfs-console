import { access, readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { type PluginWorkKind, ProjectId } from '@dfs/contracts'
import { IDLE_REASONS, type IdleReason, MAINTENANCE_QUIET_MS } from '@dfs/contracts/desktop'
import { projectIdFrom } from '@dfs/plugin-server/project-files'
import { type RenderMarker, renderFiles, renderTarget } from '@dfs/plugin-server/render-files'
import type { ProjectSummary } from '../shared/api.ts'
import { processAlive } from './data-dir-lock.ts'
import { sha256 } from './hash.ts'
import { readEngineProject } from './projects.ts'

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export function isWriteMethod(method: string | undefined) {
  return !READ_METHODS.has((method ?? 'GET').toUpperCase())
}

export interface PluginWorkAnswer {
  kinds: PluginWorkKind[]
  unanswered: number
}

export interface IdleSources {
  conversations: () => { running: number; waiting: number; queued: number }
  plugins: () => Promise<PluginWorkAnswer>
  transfers?: () => boolean
  climbs?: () => boolean
  storage?: () => boolean
  renders?: () => Promise<boolean>
  unsaved?: () => Promise<boolean>
  now?: () => number
  quietMs?: number
}

export class IdleCheck {
  readonly #sources: IdleSources
  readonly #now: () => number
  readonly #quietMs: number
  #lastActivity: number | null = null
  #writes = 0

  constructor(sources: IdleSources) {
    this.#sources = sources
    this.#now = sources.now ?? Date.now
    this.#quietMs = sources.quietMs ?? MAINTENANCE_QUIET_MS
  }

  get lastActivity() {
    return this.#lastActivity
  }

  get writing() {
    return this.#writes
  }

  touch() {
    this.#lastActivity = this.#now()
  }

  beginWrite() {
    this.touch()
    this.#writes++
    let done = false
    return () => {
      if (done) return
      done = true
      this.#writes--
      this.touch()
    }
  }

  async reasons(): Promise<IdleReason[]> {
    const found = new Set<IdleReason>()
    const sample = () => {
      const threads = this.#sources.conversations()
      if (this.#sources.transfers?.()) found.add('upload')
      if (threads.running || threads.waiting || threads.queued) found.add('turn')
      if (this.#writes > 0) found.add('write')
      if (this.#sources.climbs?.()) found.add('climb')
      if (this.#sources.storage?.()) found.add('storage')
    }
    sample()
    const [plugins, rendering, unsaved] = await Promise.all([
      this.#sources.plugins(),
      this.#sources.renders?.().catch(() => true) ?? false,
      this.#sources.unsaved?.().catch(() => true) ?? false,
    ])
    sample()
    if (rendering) found.add('render')
    if (unsaved) found.add('unsaved')
    for (const kind of plugins.kinds) found.add(kind)
    if (plugins.unanswered) found.add('plugin')
    if (this.#lastActivity !== null && this.#now() - this.#lastActivity < this.#quietMs) found.add('activity')
    return IDLE_REASONS.filter((reason) => found.has(reason))
  }
}

async function parkedRender(root: string, key: string, name: string) {
  const dir = join(root, key, 'renders')
  try {
    const marker = JSON.parse(await readFile(join(dir, name), 'utf8')) as RenderMarker
    if (!ProjectId.safeParse(marker.projectId).success || !marker.dir) return false
    let repo = dirname(dirname(marker.out))
    if (marker.dir !== '.') for (const _ of marker.dir.split('/')) repo = dirname(repo)
    const hash = sha256(repo).slice(0, 16)
    if (key !== hash && key !== `${hash}-${marker.projectId}`) return false
    if (!renderTarget(marker, repo)) return false
    const current = projectIdFrom('/', repo)
    if (!current || current === marker.projectId) return false
    if (name === 'storing.json') return true
    if (marker.pid && Number.isSafeInteger(marker.pid) && marker.pid > 0 && !processAlive(marker.pid)) return true
    const exit = await readFile(join(dir, 'exit', marker.id), 'utf8').catch(() => '')
    if (/^\d+$/.test(exit.trim())) return true
    const { records } = JSON.parse(await readFile(join(dir, 'records.json'), 'utf8'))
    return records.some((record: { id: string }) => record.id === marker.id)
  } catch {
    return false
  }
}

async function unfinishedRenders(editorDataDir: string) {
  const markers = new Set<string>()
  let uncertain = false
  const unavailable = (error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') uncertain = true
  }
  const projects = await readdir(editorDataDir, { withFileTypes: true }).catch((error) => {
    unavailable(error)
    return []
  })
  await Promise.all(
    projects.map(async (project) => {
      if (project.isFile()) return
      for (const marker of ['active.json', 'storing.json']) {
        try {
          await access(join(editorDataDir, project.name, 'renders', marker))
          if (!(await parkedRender(editorDataDir, project.name, marker))) {
            markers.add(project.name)
            return
          }
        } catch (error) {
          unavailable(error as NodeJS.ErrnoException)
        }
      }
    }),
  )
  return { markers, uncertain }
}

export async function rendersOutside(editorDataDir: string) {
  const { markers, uncertain } = await unfinishedRenders(editorDataDir)
  return uncertain || markers.size > 0
}

export async function rendersToResume(
  editorDataDir: string,
  editorCacheDir: string,
  list: () => Pick<ProjectSummary, 'id' | 'dir' | 'problem'>[],
) {
  const { markers } = await unfinishedRenders(editorDataDir)
  if (!markers.size) return []
  const ids: string[] = []
  for (const { id, dir, problem } of list()) {
    const key = sha256(dir).slice(0, 16)
    if (problem || !(markers.has(key) || markers.has(`${key}-${id}`))) continue
    const files = renderFiles(join(editorDataDir, key), join(editorCacheDir, key), dir, id)
    if (!files || !(files.active || files.storing)) continue
    const engine = readEngineProject(dir)
    if (!engine) continue
    if (files.active && (files.active.engine !== engine.engine || files.active.dir !== engine.dir)) continue
    ids.push(id)
  }
  return ids
}
