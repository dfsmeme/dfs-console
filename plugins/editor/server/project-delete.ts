import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import path from 'node:path'
import {
  clipProjectDeleteText,
  copyOf,
  type ProjectDeleteFailure,
  type ProjectDeleteReport,
  type ProjectDeleteRequest,
  projectDeleteErrorReason,
} from '@dfs/contracts'
import { renderDeletion } from '@dfs/plugin-server/render-files'
import { writeAtomically } from './atomic-write.ts'
import { projectDeleteCopy } from './copy/project-delete.ts'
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

export async function editorProjectDelete(
  source: EditorDeleteSource,
  request: ProjectDeleteRequest,
): Promise<ProjectDeleteReport> {
  const empty: ProjectDeleteReport = { blocked: null, deletes: [], keeps: [], failures: [] }
  if ((await source.projectId()) !== request.projectId) return { ...empty, blocked: OTHER_PROJECT() }
  const rendering = source.rendering()
  const blocked = rendering ? clipProjectDeleteText(copyOf(projectDeleteCopy).rendering(rendering)) : null
  if (request.action === 'check' || blocked) return { ...empty, blocked }
  const dirs = editorDataDirs(source)
  const record = source.dataDirFor(source.repoDir)
  const cache = source.cacheDirFor(source.repoDir)
  const suffix = `-${request.projectId}`
  if (renderDeletion(record + suffix, request.projectId) === 'all') {
    dirs.data.push(record + suffix)
    dirs.cache.push(cache + suffix)
  }
  const root = renderDeletion(record, request.projectId)
  const failures: ProjectDeleteFailure[] = []
  await removeAll(
    dirs.cache.filter((dir) => root !== 'keep' || dir !== cache),
    copyOf(projectDeleteCopy).cacheFailed,
    failures,
  )
  const text = copyOf(projectDeleteCopy).recordsFailed
  await removeAll(
    dirs.data.filter((dir) => dir !== record),
    text,
    failures,
  )
  if (root === 'all' && !failures.length) await removeAll([record], text, failures)
  if (typeof root === 'object' && !failures.length) {
    const dir = path.join(record, 'renders')
    const logs = root.logs.map((name) => path.join(dir, 'logs', name))
    for (const file of [...logs, path.join(dir, 'settings.json')]) {
      await clean(file, text, failures, () => rm(file, { force: true }))
    }
    if (!failures.length) {
      const file = path.join(dir, 'records.json')
      await clean(file, text, failures, () =>
        writeAtomically(file, JSON.stringify({ version: 1, records: root.legacy }, null, 2)),
      )
    }
  }
  return { ...empty, failures }
}
