import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { type EngineProject, readWebVideo, WEB_ENTRY } from '@dfs/contracts'
import type { HyperframesInfo } from '../shared/api.ts'
import { checkFilm } from './film-check.ts'
import { hyperframesRuntime } from './hyperframes-runtime.ts'
import { projectId } from './project.ts'

const PINNED = /(?<![\w@/.-])hyperframes@(\d+\.\d+\.\d+[\w.+-]*)/g
const EXACT = /^[\^~]?(\d+\.\d+\.\d+[\w.+-]*)$/

export function pinnedVersions(packageText: string | null): string[] {
  let pkg: Record<string, unknown>
  try {
    pkg = JSON.parse(packageText ?? '{}') as Record<string, unknown>
    if (!pkg || typeof pkg !== 'object') return []
  } catch {
    return []
  }
  const versions = new Set<string>()
  for (const field of ['dependencies', 'devDependencies']) {
    for (const [name, range] of Object.entries((pkg[field] ?? {}) as Record<string, unknown>)) {
      if (name !== 'hyperframes' && !name.startsWith('@hyperframes/')) continue
      const exact = typeof range === 'string' ? EXACT.exec(range) : null
      if (exact?.[1]) versions.add(exact[1])
    }
  }
  for (const script of Object.values((pkg.scripts ?? {}) as Record<string, unknown>)) {
    if (typeof script !== 'string') continue
    for (const match of script.matchAll(PINNED)) if (match[1]) versions.add(match[1])
  }
  return [...versions].sort()
}

export function bundledVersion() {
  for (let dir = path.dirname(hyperframesRuntime()); dir !== path.dirname(dir); dir = path.dirname(dir)) {
    try {
      const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
        name?: string
        version?: string
      }
      if (pkg.name === '@hyperframes/core') return pkg.version ?? '?'
    } catch {}
  }
  return '?'
}

async function webVideoOf(dir: string) {
  const read = readWebVideo(await readFile(path.join(dir, WEB_ENTRY), 'utf8').catch(() => ''))
  return read.ok ? read.video : null
}

export async function hyperframesInfo(repoDir: string, project: EngineProject): Promise<HyperframesInfo> {
  const dir = path.join(repoDir, project.dir)
  const web = project.engine === 'web'
  const packageText = web ? null : await readFile(path.join(dir, 'package.json'), 'utf8').catch(() => null)
  return {
    engine: project.engine,
    video: web ? await webVideoOf(dir) : null,
    id: projectId(`${repoDir}${path.sep}${project.engine}:${project.dir}`),
    name: path.basename(repoDir),
    dir: project.dir,
    repoDir,
    versions: web ? null : { project: pinnedVersions(packageText), editor: bundledVersion() },
    issues: await checkFilm(dir, project.engine),
  }
}
