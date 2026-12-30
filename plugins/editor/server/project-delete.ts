import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { readdir, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import {
  clipProjectDeleteText,
  copyOf,
  type ProjectDeleteFailure,
  type ProjectDeleteLine,
  type ProjectDeleteReport,
  type ProjectDeleteRequest,
  projectDeleteErrorReason,
} from '@dfs/contracts'
import { activeRender, renderDeletion } from '@dfs/plugin-server/render-files'
import { writeAtomically } from './atomic-write.ts'
import { projectDeleteCopy } from './copy/project-delete.ts'
import { DATA_FILE } from './publishing/store.ts'
import { isAlive } from './renders/process.ts'
import { engineKey } from './repo.ts'

export const ENGINE_DIRS_FILE = 'engine-dirs.json'
export const OTHER_PROJECT = (): string => copyOf(projectDeleteCopy).wrongProject

export interface EditorDeleteSource {
  repoDir: string
  projectId: () => Promise<string | null>
  engineDirs: () => readonly string[]
  dataDirFor: (key: string) => string
  cacheDirFor: (key: string) => string
  rendering: () => string | null
  detached?: boolean
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

export function recordedEngineDirs(dataDir: string): string[] {
  const recorded = readJson(path.join(dataDir, ENGINE_DIRS_FILE))
  return Array.isArray(recorded) ? [...new Set(recorded.filter((dir): dir is string => typeof dir === 'string'))] : []
}

export function recordEngineDirs(dataDir: string, dirs: readonly string[]) {
  const known = recordedEngineDirs(dataDir)
  const merged = [...new Set([...known, ...dirs])]
  if (merged.length === known.length) return
  const file = path.join(dataDir, ENGINE_DIRS_FILE)
  try {
    mkdirSync(dataDir, { recursive: true })
    writeFileSync(`${file}.tmp`, JSON.stringify(merged))
    renameSync(`${file}.tmp`, file)
  } catch {}
}

export function detachedRender(repoDir: string, dataDir: string, projectId: string): string | null {
  for (const dir of [dataDir, `${dataDir}-${projectId}`]) {
    const active = activeRender(dir, repoDir, projectId)
    if (!active || !Number.isInteger(active.pid) || Number(active.pid) <= 0) continue
    if (existsSync(path.join(dir, 'renders', 'exit', active.id))) continue
    if (isAlive(Number(active.pid), active.startTicks ?? null)) return active.name
  }
  return null
}

export function editorDataDirs(
  source: Pick<EditorDeleteSource, 'repoDir' | 'engineDirs' | 'dataDirFor' | 'cacheDirFor'>,
) {
  const keys = new Set([source.repoDir])
  for (const dir of source.engineDirs()) {
    keys.add(engineKey(source.repoDir, dir))
    keys.add(`${source.repoDir}${path.sep}${dir}`)
  }
  const data = [...keys].map((key) => source.dataDirFor(key))
  const cache = [...keys].map((key) => source.cacheDirFor(key))
  return { data: [...new Set(data)], cache: [...new Set(cache)] }
}

async function clean(file: string, text: string, failures: ProjectDeleteFailure[], action: () => Promise<void>) {
  try {
    await action()
  } catch (error) {
    failures.push({
      text: clipProjectDeleteText(copyOf(projectDeleteCopy).textError(text, projectDeleteErrorReason(error))),
      path: file,
    })
  }
}

async function removeAll(dirs: readonly string[], text: string, failures: ProjectDeleteFailure[]) {
  for (const dir of dirs) {
    await clean(dir, text, failures, () => rm(dir, { recursive: true, force: true, maxRetries: 2 }))
  }
}

function deletion(source: EditorDeleteSource, projectId: string) {
  const { data, cache } = editorDataDirs(source)
  const record = source.dataDirFor(source.repoDir)
  const recordCache = source.cacheDirFor(source.repoDir)
  const suffix = `-${projectId}`
  if (renderDeletion(record + suffix, projectId) === 'all') {
    data.push(record + suffix)
    cache.push(recordCache + suffix)
  }
  const root = renderDeletion(record, projectId)
  return {
    record,
    root,
    data: data.filter((dir) => dir !== record),
    cache: cache.filter((dir) => root !== 'keep' || dir !== recordCache),
  }
}

const publishingOf = (dataDir: string) => path.join(dataDir, 'renders', 'publishing')
const recordPublishing = (record: string, logs: readonly string[]) =>
  logs.map((name) => path.join(publishingOf(record), path.basename(name, '.log')))

async function countPublishing(dir: string) {
  try {
    const { covers, ideas, activities } = JSON.parse(await readFile(path.join(dir, DATA_FILE), 'utf8'))
    return [covers.length, ideas.length, activities.length].map(Number)
  } catch {
    const files = await readdir(dir).catch(() => [])
    return [files.filter((name) => /^cov_.*\.png$/.test(name)).length, 0, 0]
  }
}

async function publishingLines({ record, root, data }: ReturnType<typeof deletion>): Promise<ProjectDeleteLine[]> {
  const whole = root === 'all' ? [record, ...data] : data
  const dirs = typeof root === 'object' ? recordPublishing(record, root.logs) : []
  for (const parent of whole.map(publishingOf)) {
    const names = await readdir(parent).catch(() => [])
    dirs.push(...names.map((name) => path.join(parent, name)))
  }
  const total = [0, 0, 0]
  for (const counts of await Promise.all(dirs.map(countPublishing))) {
    for (const [at, count] of counts.entries()) total[at] = (total[at] ?? 0) + count
  }
  const [covers = 0, ideas = 0, activities = 0] = total
  const text = copyOf(projectDeleteCopy).publishing(covers, ideas, activities)
  return text ? [{ text, items: [] }] : []
}

export async function editorProjectDelete(
  source: EditorDeleteSource,
  request: ProjectDeleteRequest,
): Promise<ProjectDeleteReport> {
  const empty: ProjectDeleteReport = { blocked: null, deletes: [], keeps: [], failures: [] }
  if ((await source.projectId()) !== request.projectId) return { ...empty, blocked: OTHER_PROJECT() }
  const rendering = source.rendering()
  const copy = copyOf(projectDeleteCopy)
  const blocked = rendering
    ? clipProjectDeleteText(source.detached ? copy.detached(rendering) : copy.rendering(rendering))
    : null
  const plan = deletion(source, request.projectId)
  if (request.action === 'check') return { ...empty, blocked, deletes: await publishingLines(plan) }
  if (blocked) return { ...empty, blocked }
  const { record, root } = plan
  const failures: ProjectDeleteFailure[] = []
  await removeAll(plan.cache, copyOf(projectDeleteCopy).cacheFailed, failures)
  const text = copyOf(projectDeleteCopy).recordsFailed
  await removeAll(plan.data, text, failures)
  if (root === 'all' && !failures.length) await removeAll([record], text, failures)
  if (typeof root === 'object' && !failures.length) {
    const dir = path.join(record, 'renders')
    const logs = root.logs.map((name) => path.join(dir, 'logs', name))
    for (const file of [...logs, path.join(dir, 'settings.json')]) {
      await clean(file, text, failures, () => rm(file, { force: true }))
    }
    await removeAll(recordPublishing(record, root.logs), text, failures)
    if (!failures.length) {
      const file = path.join(dir, 'records.json')
      await clean(file, text, failures, () =>
        writeAtomically(file, JSON.stringify({ version: 1, records: root.legacy }, null, 2)),
      )
    }
  }
  return { ...empty, failures }
}
