import { randomBytes } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  type Stats,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { copyOf, fileNameProblem, type HostPlatform, relPathSegments } from '@dfs/contracts'
import { TRASH_KEEP_MS, type TrashBatch, type TrashItem } from '../shared/project-files.ts'
import { fileWritesCopy } from './copy/file-writes.ts'
import { hostPathOf, TRASH_DIR } from './file-listing.ts'
import { HOST_PLATFORM } from './paths.ts'

const WIN_RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i
const PROTECTED_TOP = new Set(['.git', '.dfs'])
const BUSY_CODES = new Set(['EBUSY', 'EPERM', 'EACCES'])
const BUSY_RETRY_MS = 200
const BUSY_GIVE_UP_MS = 2000
const BATCH_ID = /^\d{8}-\d{6}-[a-z0-9]{4}$/

export class FileWriteError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, message: string, code = 'bad') {
    super(message)
    this.status = status
    this.code = code
  }
}

export interface WriteOptions {
  platform?: HostPlatform
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

function codeOf(error: unknown) {
  return (error as { code?: string })?.code ?? ''
}

export function writableSegments(rel: string): string[] | null {
  const segments = relPathSegments(rel)
  if (!segments?.length) return null
  if (PROTECTED_TOP.has(segments[0] as string)) return null
  if (segments.some((segment) => WIN_RESERVED.test(segment) || /[. ]$/.test(segment) || /[*?"<>|]/.test(segment)))
    return null
  return segments
}

export function writablePath(root: string, rel: string, platform: HostPlatform = HOST_PLATFORM) {
  const segments = writableSegments(rel)
  if (!segments) throw new FileWriteError(400, copyOf(fileWritesCopy).badPath)
  let stat: Stats | null = null
  for (let index = 1; index <= segments.length; index += 1) {
    try {
      stat = lstatSync(hostPathOf(root, segments.slice(0, index), platform))
    } catch {
      throw new FileWriteError(404, copyOf(fileWritesCopy).missing, 'missing')
    }
    if (stat.isSymbolicLink()) throw new FileWriteError(400, copyOf(fileWritesCopy).badPath)
  }
  return { full: hostPathOf(root, segments), rel: segments.join('/'), segments, stat: stat as Stats }
}

export function nameProblemText(name: string) {
  const problem = fileNameProblem(name)
  return problem ? copyOf(fileWritesCopy).nameProblems[problem] : null
}

export async function retryBusy<T>(action: () => T, name: string, options: WriteOptions): Promise<T> {
  const platform = options.platform ?? HOST_PLATFORM
  const now = options.now ?? Date.now
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const start = now()
  for (;;) {
    try {
      return action()
    } catch (error) {
      if (platform !== 'win32' || !BUSY_CODES.has(codeOf(error))) throw error
      if (now() - start >= BUSY_GIVE_UP_MS) throw new FileWriteError(423, copyOf(fileWritesCopy).busy(name), 'busy')
      await sleep(BUSY_RETRY_MS)
    }
  }
}

const queues = new Map<string, Promise<unknown>>()

export function queueWrite<T>(key: string, work: () => Promise<T>): Promise<T> {
  const before = queues.get(key) ?? Promise.resolve()
  const next = before.catch(() => {}).then(work)
  queues.set(key, next)
  void next
    .catch(() => {})
    .finally(() => {
      if (queues.get(key) === next) queues.delete(key)
    })
  return next
}

function sameName(a: string, b: string, platform: HostPlatform) {
  return platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

export async function renameEntry(root: string, rel: string, name: string, options: WriteOptions = {}) {
  const platform = options.platform ?? HOST_PLATFORM
  const target = writablePath(root, rel)
  const problem = nameProblemText(name)
  if (problem) throw new FileWriteError(400, problem)
  const oldName = target.segments[target.segments.length - 1] as string
  if (oldName === name) throw new FileWriteError(400, copyOf(fileWritesCopy).unchanged)
  const parent = dirname(target.full)
  const caseOnly = sameName(oldName, name, platform)
  if (!caseOnly && readdirSync(parent).some((entry) => sameName(entry, name, platform)))
    throw new FileWriteError(409, copyOf(fileWritesCopy).sameName, 'exists')
  const next = join(parent, name)
  if (caseOnly && platform === 'win32') {
    const temp = join(parent, `.${name}.${randomBytes(3).toString('hex')}.renaming`)
    await retryBusy(() => renameSync(target.full, temp), oldName, options)
    await retryBusy(() => renameSync(temp, next), oldName, options)
  } else await retryBusy(() => renameSync(target.full, next), oldName, options)
  const segments = [...target.segments.slice(0, -1), name]
  return segments.join('/')
}

function trashRoot(root: string) {
  return join(root, ...TRASH_DIR.split('/'))
}

function ensureTrash(root: string) {
  const dir = trashRoot(root)
  mkdirSync(dir, { recursive: true })
  const ignore = join(dir, '.gitignore')
  if (!existsSync(ignore)) writeFileSync(ignore, '*\n')
  return dir
}

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function batchIdOf(at: number) {
  const d = new Date(at)
  const date = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`
  const time = `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  return `${date}-${time}-${randomBytes(2).toString('hex')}`
}

function sizeOf(full: string, stat: Stats): number {
  if (!stat.isDirectory()) return stat.size
  let total = 0
  for (const entry of readdirSync(full, { withFileTypes: true })) {
    const child = join(full, entry.name)
    try {
      total += sizeOf(child, lstatSync(child))
    } catch {}
  }
  return total
}

function withoutNested(rels: readonly string[]) {
  const sorted = [...new Set(rels)].sort()
  return sorted.filter((rel) => !sorted.some((other) => other !== rel && rel.startsWith(`${other}/`)))
}

export async function trashEntries(
  root: string,
  rels: readonly string[],
  threadId: string | null,
  options: WriteOptions = {},
): Promise<TrashBatch | 'cross-device'> {
  const now = options.now ?? Date.now
  const targets = withoutNested(rels).map((rel) => writablePath(root, rel))
  const at = now()
  const id = batchIdOf(at)
  const batchDir = join(ensureTrash(root), id)
  const moved: { from: string; to: string }[] = []
  const items: TrashItem[] = []
  try {
    for (const target of targets) {
      const to = join(batchDir, ...target.segments)
      mkdirSync(dirname(to), { recursive: true })
      const size = sizeOf(target.full, target.stat)
      await retryBusy(() => renameSync(target.full, to), basename(target.full), options)
      moved.push({ from: target.full, to })
      items.push({ path: target.rel, kind: target.stat.isDirectory() ? 'dir' : 'file', size })
    }
  } catch (error) {
    for (const { from, to } of moved.reverse()) {
      try {
        renameSync(to, from)
      } catch {}
    }
    rmSync(batchDir, { recursive: true, force: true })
    if (codeOf(error) === 'EXDEV') return 'cross-device'
    throw error
  }
  const batch: TrashBatch = { id, at, threadId, items }
  writeFileSync(join(trashRoot(root), `${id}.json`), `${JSON.stringify(batch, null, 2)}\n`)
  return batch
}

export async function deleteEntries(root: string, rels: readonly string[], options: WriteOptions = {}) {
  const targets = withoutNested(rels).map((rel) => writablePath(root, rel))
  for (const target of targets)
    await retryBusy(() => rmSync(target.full, { recursive: true, force: true }), basename(target.full), options)
  return targets.map((target) => target.rel)
}

function readBatch(root: string, id: string): TrashBatch | null {
  if (!BATCH_ID.test(id)) return null
  try {
    const parsed = JSON.parse(readFileSync(join(trashRoot(root), `${id}.json`), 'utf8')) as TrashBatch
    return parsed && parsed.id === id && Array.isArray(parsed.items) ? parsed : null
  } catch {
    return null
  }
}

export function listTrash(root: string): TrashBatch[] {
  let names: string[] = []
  try {
    names = readdirSync(trashRoot(root))
  } catch {
    return []
  }
  return names
    .filter((name) => name.endsWith('.json'))
    .map((name) => readBatch(root, name.slice(0, -5)))
    .filter((batch): batch is TrashBatch => batch !== null)
    .sort((a, b) => b.at - a.at)
}

function freePath(full: string) {
  if (!existsSync(full)) return full
  const ext = extname(full)
  const stem = basename(full, ext)
  const dir = dirname(full)
  for (let index = 1; ; index += 1) {
    const name = copyOf(fileWritesCopy).restoredName(index === 1 ? stem : `${stem} ${index}`, ext)
    const candidate = join(dir, name)
    if (!existsSync(candidate)) return candidate
  }
}

export async function restoreBatch(root: string, id: string, options: WriteOptions = {}) {
  const batch = readBatch(root, id)
  if (!batch) throw new FileWriteError(404, copyOf(fileWritesCopy).noBatch, 'missing')
  const batchDir = join(trashRoot(root), id)
  const restored: string[] = []
  for (const item of batch.items) {
    const segments = writableSegments(item.path)
    if (!segments) continue
    const from = join(batchDir, ...segments)
    if (!existsSync(from)) continue
    mkdirSync(dirname(hostPathOf(root, segments)), { recursive: true })
    const to = freePath(hostPathOf(root, segments))
    await retryBusy(() => renameSync(from, to), basename(from), options)
    restored.push([...segments.slice(0, -1), basename(to)].join('/'))
  }
  purgeBatch(root, id)
  return restored
}

export function purgeBatch(root: string, id: string) {
  if (!BATCH_ID.test(id)) throw new FileWriteError(404, copyOf(fileWritesCopy).noBatch, 'missing')
  rmSync(join(trashRoot(root), id), { recursive: true, force: true })
  rmSync(join(trashRoot(root), `${id}.json`), { force: true })
}

export function emptyTrash(root: string) {
  for (const batch of listTrash(root)) purgeBatch(root, batch.id)
  for (const name of safeNames(trashRoot(root)))
    if (BATCH_ID.test(name)) rmSync(join(trashRoot(root), name), { recursive: true, force: true })
}

function safeNames(dir: string) {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

export function purgeOldTrash(root: string, now = Date.now()) {
  let removed = 0
  for (const batch of listTrash(root)) {
    if (now - batch.at < TRASH_KEEP_MS) continue
    purgeBatch(root, batch.id)
    removed += 1
  }
  return removed
}
