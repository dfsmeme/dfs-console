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

async function removeAll(dirs: readonly string[], text: string, failures: ProjectDeleteFailure[]) {
  for (const dir of dirs) {
    try {
      await rm(dir, { recursive: true, force: true, maxRetries: 2 })
    } catch (error) {
      failures.push({
        text: clipProjectDeleteText(copyOf(projectDeleteCopy).textError(text, projectDeleteErrorReason(error))),
        path: dir,
      })
    }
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
  const failures: ProjectDeleteFailure[] = []
  await removeAll(dirs.cache, copyOf(projectDeleteCopy).cacheFailed, failures)
  await removeAll(
    dirs.data.filter((dir) => dir !== record),
    copyOf(projectDeleteCopy).recordsFailed,
    failures,
  )
  if (!failures.length) await removeAll([record], copyOf(projectDeleteCopy).recordsFailed, failures)
  return { ...empty, failures }
}
