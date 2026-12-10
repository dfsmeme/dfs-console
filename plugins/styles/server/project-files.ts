import { createHash } from 'node:crypto'
import { copyFile, lstat, mkdir, readFile, realpath, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { copyOf, HOST_PROJECTS_PATH, HostProjects, isProjectFilePath } from '@dfs/contracts'
import { projectFilesCopy } from './copy/project-files.ts'
import type { HostClient } from './host-client.ts'

export const COPY_BYTES_LIMIT = 500_000_000
const BLOCKED_TOP = ['.dfs', '.git']

export function targetProblem(to: string) {
  if (!to.trim()) return copyOf(projectFilesCopy).needTarget
  if (to.includes('\\')) return copyOf(projectFilesCopy).slashes
  if (to.startsWith('/') || /^[A-Za-z]:/.test(to)) return copyOf(projectFilesCopy).relative
  const parts = to.split('/').filter(Boolean)
  if (parts.includes('..') || parts.includes('.')) return copyOf(projectFilesCopy).noDots
  if (parts[0] && BLOCKED_TOP.includes(parts[0])) return copyOf(projectFilesCopy).noHidden
  return null
}

export interface CopyItem {
  from: string
  to: string
  size: number
}

export interface CopyReport {
  copied: string[]
  same: string[]
  conflicts: string[]
}

function within(root: string, target: string) {
  const relative = path.relative(root, target)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

async function existing(file: string) {
  try {
    return await lstat(file)
  } catch {
    return null
  }
}

async function sameContent(a: string, b: string) {
  const [left, right] = await Promise.all([readFile(a), readFile(b)])
  if (left.length !== right.length) return false
  return createHash('sha256').update(left).digest('hex') === createHash('sha256').update(right).digest('hex')
}

async function nearestDir(root: string, dir: string) {
  let current = dir
  while (within(root, current)) {
    const info = await existing(current)
    if (info) return { dir: current, info }
    current = path.dirname(current)
  }
  return null
}

export async function copyIntoProject(projectDir: string, items: readonly CopyItem[], overwrite: boolean) {
  const root = await realpath(projectDir)
  const report: CopyReport = { copied: [], same: [], conflicts: [] }
  const plans: { item: CopyItem; target: string }[] = []
  for (const item of items) {
    const problem = targetProblem(item.to)
    if (problem) throw new Error(copyOf(projectFilesCopy).itemProblem(item.to, problem))
    const target = path.join(root, item.to)
    if (!within(root, target)) throw new Error(copyOf(projectFilesCopy).outside(item.to))
    const parent = await nearestDir(root, path.dirname(target))
    if (!parent?.info.isDirectory() || !within(root, await realpath(parent.dir)))
      throw new Error(copyOf(projectFilesCopy).parentBad(item.to))
    const info = await existing(target)
    if (info && !info.isFile()) throw new Error(copyOf(projectFilesCopy).exists(item.to))
    if (info && (await sameContent(item.from, target))) report.same.push(item.to)
    else if (info && !overwrite) report.conflicts.push(item.to)
    else plans.push({ item, target })
  }
  if (report.conflicts.length) return report
  for (const { item, target } of plans) {
    await mkdir(path.dirname(target), { recursive: true })
    if (!within(root, await realpath(path.dirname(target))))
      throw new Error(copyOf(projectFilesCopy).parentOutside(item.to))
    const temp = `${target}.${process.pid}.part`
    try {
      await copyFile(item.from, temp)
      await rename(temp, target)
    } catch (error) {
      await rm(temp, { force: true })
      throw error
    }
    report.copied.push(item.to)
  }
  return report
}

export class ProjectDirs {
  readonly #host: Pick<HostClient, 'get'>

  constructor(host: Pick<HostClient, 'get'>) {
    this.#host = host
  }

  async dirOf(projectId: string) {
    const res = await this.#host.get(HOST_PROJECTS_PATH, { signal: AbortSignal.timeout(5000) })
    if (!res.ok) throw new Error(copyOf(projectFilesCopy).projectsFailed(res.status))
    const project = HostProjects.parse(await res.json()).projects.find((item) => item.id === projectId)
    if (!project) throw new Error(copyOf(projectFilesCopy).noProject)
    if (!project.dir) throw new Error(copyOf(projectFilesCopy).noProjectDir)
    return project.dir
  }
}

export async function projectFile(projectDir: string, relative: string) {
  if (!isProjectFilePath(relative)) throw new Error(copyOf(projectFilesCopy).needRelative)
  const root = await realpath(projectDir)
  const file = await realpath(path.join(root, relative)).catch(() => null)
  if (!file) throw new Error(copyOf(projectFilesCopy).notInProject(relative))
  if (!file.startsWith(`${root}${path.sep}`)) throw new Error(copyOf(projectFilesCopy).projectOnly)
  const info = await stat(file)
  if (!info.isFile()) throw new Error(copyOf(projectFilesCopy).notFile(relative))
  return { file, size: info.size }
}
