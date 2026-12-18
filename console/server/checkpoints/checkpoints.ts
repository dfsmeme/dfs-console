import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { copyOf, projectDeleteErrorReason, type ToolFileWrite } from '@dfs/contracts'
import type { PluginTurnChange, PluginTurnUndone, TurnChanges, TurnFile, UndoConflict } from '../../shared/api.ts'
import { checkpointsCopy } from '../copy/checkpoints/checkpoints.ts'
import type { Database } from '../db.ts'
import { type PluginOf, type PluginWriter, type Recording, TurnRecorder } from './recorder.ts'
import { dropRefs, GitQueue, ShadowRepo, worktreeIndex } from './shadow-repo.ts'
import { applyUndo, planUndo, type Segment } from './undo.ts'

export interface CheckpointRecord {
  turnId: string
  threadId: string
  projectId: string
  worktree: string | null
  before: string
  after: string | null
  segments: Segment[]
  files: TurnFile[]
  ownerEdits: string[]
  uncertain: string[]
  plugins: PluginTurnChange[]
  undoResult: UndoRecord | null
  createdAt: number
  finishedAt: number | null
  undoneAt: number | null
  notedAt: number | null
}

export interface UndoRecord {
  paths: string[]
  kept?: string[]
  plugins: PluginTurnUndone[]
}

interface CheckpointRow {
  turn_id: string
  thread_id: string
  project_id: string
  worktree: string | null
  before_commit: string
  after_commit: string | null
  segments: string | null
  files: string | null
  owner_edits: string | null
  uncertain: string | null
  plugin_changes: string | null
  undo_result: string | null
  created_at: number
  finished_at: number | null
  undone_at: number | null
  noted_at: number | null
}

export interface TurnRecording {
  readonly turnId: string
  readonly recorder: TurnRecorder
}

export interface FinishedChanges {
  files: TurnFile[]
  ownerEdits: string[]
  uncertain: string[]
}

export type UndoResult<T = void> =
  | { ok: true; paths: string[]; kept: string[]; applied: T }
  | { ok: false; conflicts: UndoConflict[] }

export interface UndoOptions<T> {
  exclude?: ReadonlySet<string>
  keep?: ReadonlySet<string>
  beforeApply?: () => Promise<T>
}

export interface CheckpointsOptions {
  db: Database
  dir: string
  now?: () => number
  idleIntervalMs?: number
  marginMs?: number
  beginTimeoutMs?: number
}

export const BEGIN_TIMEOUT_MS = 60_000
export const EMPTY_GLOBAL_CONFIG = 'empty.gitconfig'

const COLUMNS =
  'turn_id, thread_id, project_id, worktree, before_commit, after_commit, segments, files, owner_edits, uncertain, plugin_changes, undo_result, created_at, finished_at, undone_at, noted_at'

function parseList<T>(text: string | null): T[] {
  if (!text) return []
  try {
    const value = JSON.parse(text) as unknown
    return Array.isArray(value) ? (value as T[]) : []
  } catch {
    return []
  }
}

function parseObject<T>(text: string | null): T | null {
  if (!text) return null
  try {
    const value = JSON.parse(text) as unknown
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as T) : null
  } catch {
    return null
  }
}

function toRecord(row: CheckpointRow): CheckpointRecord {
  return {
    turnId: row.turn_id,
    threadId: row.thread_id,
    projectId: row.project_id,
    worktree: row.worktree ?? null,
    before: row.before_commit,
    after: row.after_commit,
    segments: parseList<Segment>(row.segments),
    files: parseList<TurnFile>(row.files),
    ownerEdits: parseList<string>(row.owner_edits),
    uncertain: parseList<string>(row.uncertain),
    plugins: parseList<PluginTurnChange>(row.plugin_changes),
    undoResult: parseObject<UndoRecord>(row.undo_result),
    createdAt: row.created_at,
    finishedAt: row.finished_at,
    undoneAt: row.undone_at,
    notedAt: row.noted_at,
  }
}

function threadRefs(threadId: string) {
  return `refs/dfs/${threadId}/`
}

function turnRef(threadId: string, turnId: string, side: 'before' | 'after') {
  return `${threadRefs(threadId)}${turnId}/${side}`
}

function workTreeRoots(workTree: string) {
  const roots = [resolve(workTree)]
  try {
    roots.push(realpathSync(workTree))
  } catch {}
  return [...new Set(roots)]
}

function repoPaths(named: readonly string[], workTree: string) {
  const roots = workTreeRoots(workTree)
  const paths = new Set<string>()
  for (const path of named) {
    for (const root of roots) {
      const inside = relative(root, resolve(root, path))
      if (!inside || inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) continue
      paths.add(inside.split(sep).join('/'))
      break
    }
  }
  return paths
}

async function verifiedPaths(repo: ShadowRepo, start: string, end: string, writes: readonly ToolFileWrite[]) {
  const before = await repo.listing(start)
  const after = await repo.listing(end)
  const digest = async (oid: string) =>
    createHash('sha256')
      .update(await repo.readBlob(oid))
      .digest('hex')
  const verified = new Set<string>()
  for (const file of writes) {
    const previous = before.get(file.path)
    const current = after.get(file.path)
    if (current?.mode !== '100644' || (previous && previous.mode !== current.mode)) continue
    if ((previous ? await digest(previous.oid) : null) !== file.before) continue
    if ((await digest(current.oid)) === file.after) verified.add(file.path)
  }
  return verified
}

async function pluginWriters(
  repo: ShadowRepo,
  commits: readonly string[],
  kinds: Recording['kinds'],
  plugins: Recording['plugins'],
) {
  const byPlugin = new Map<string, PluginWriter>()
  const byOthers = new Set<string>()
  for (let index = 0; index < kinds.length; index++) {
    const start = commits[index] as string
    const end = commits[index + 1] as string
    if (kinds[index] !== 'agent' || start === end) continue
    const paths = await repo.changedPaths(start, end)
    const plugin = plugins[index] ?? null
    const verified = plugin?.writes
      ? await verifiedPaths(repo, start, end, plugin.writes).catch(() => new Set<string>())
      : null
    for (const path of paths) {
      const known = byPlugin.get(path)
      if (!plugin || (verified && !verified.has(path)) || (known && known.id !== plugin.id)) byOthers.add(path)
      else byPlugin.set(path, plugin)
    }
  }
  for (const path of byOthers) byPlugin.delete(path)
  return byPlugin
}

function mergeByKind(points: string[], kinds: Recording['kinds']) {
  const segments: Omit<Segment, 'paths'>[] = []
  kinds.forEach((kind, index) => {
    const start = points[index]
    const end = points[index + 1]
    if (start === end) return
    const last = segments.at(-1)
    if (last && last.kind === kind && last.end === start) last.end = end
    else segments.push({ start, end, kind })
  })
  return segments
}

export class Checkpoints {
  readonly #db: Database
  readonly #dir: string
  readonly #now: () => number
  readonly #idleIntervalMs: number | undefined
  readonly #marginMs: number | undefined
  readonly #beginTimeoutMs: number
  readonly #globalConfig: string
  readonly #repos = new Map<string, ShadowRepo>()
  readonly #queues = new Map<string, GitQueue>()
  readonly #recordings = new Map<string, { recorder: TurnRecorder; repo: ShadowRepo; record: CheckpointRecord }>()

  constructor(options: CheckpointsOptions) {
    this.#db = options.db
    this.#dir = options.dir
    this.#now = options.now ?? Date.now
    this.#idleIntervalMs = options.idleIntervalMs
    this.#marginMs = options.marginMs
    this.#beginTimeoutMs = options.beginTimeoutMs ?? BEGIN_TIMEOUT_MS
    this.#globalConfig = join(options.dir, EMPTY_GLOBAL_CONFIG)
    mkdirSync(options.dir, { recursive: true })
    if (!existsSync(this.#globalConfig)) writeFileSync(this.#globalConfig, '')
  }

  get globalConfig() {
    return this.#globalConfig
  }

  #gitDir(projectId: string) {
    return join(this.#dir, `${projectId}.git`)
  }

  #queue(projectId: string) {
    let queue = this.#queues.get(projectId)
    if (!queue) {
      queue = new GitQueue()
      this.#queues.set(projectId, queue)
    }
    return queue
  }

  repo(projectId: string, workTree: string, worktree: string | null = null) {
    const key = `${projectId}/${worktree ?? ''}`
    const existing = this.#repos.get(key)
    if (existing && existing.workTree === workTree) return existing
    const repo = new ShadowRepo(this.#gitDir(projectId), workTree, {
      globalConfig: this.#globalConfig,
      worktree,
      queue: this.#queue(projectId),
    })
    this.#repos.set(key, repo)
    return repo
  }

  get(turnId: string) {
    const row = this.#db.prepare(`SELECT ${COLUMNS} FROM checkpoints WHERE turn_id = ?`).get(turnId) as
      | CheckpointRow
      | undefined
    return row ? toRecord(row) : undefined
  }

  isUndone(turnId: string) {
    return Boolean(this.get(turnId)?.undoneAt)
  }

  changes(record: CheckpointRecord): TurnChanges {
    return {
      turnId: record.turnId,
      files: record.files,
      ownerEdits: record.ownerEdits,
      uncertain: record.uncertain,
      plugins: record.plugins,
      undone: record.undoneAt !== null,
    }
  }

  attachPlugins(turnId: string, plugins: PluginTurnChange[], pluginFiles: ReadonlySet<string>): FinishedChanges {
    const record = this.get(turnId)
    if (!record) return { files: [], ownerEdits: [], uncertain: [] }
    const files = record.files.filter(
      (file) => !pluginFiles.has(file.path) && !(file.previousPath && pluginFiles.has(file.previousPath)),
    )
    const ownerEdits = record.ownerEdits.filter((path) => !pluginFiles.has(path))
    const remaining = new Set(files.map((file) => file.path))
    const uncertain = record.uncertain.filter((path) => remaining.has(path))
    this.#db
      .prepare('UPDATE checkpoints SET files = ?, owner_edits = ?, uncertain = ?, plugin_changes = ? WHERE turn_id = ?')
      .run(
        JSON.stringify(files),
        JSON.stringify(ownerEdits),
        JSON.stringify(uncertain),
        JSON.stringify(plugins),
        turnId,
      )
    return { files, ownerEdits, uncertain }
  }

  async begin(input: {
    threadId: string
    turnId: string
    projectId: string
    workTree: string
    worktree?: string | null
    pluginOf?: PluginOf
  }) {
    const worktree = input.worktree ?? null
    const repo = this.repo(input.projectId, input.workTree, worktree)
    const controller = new AbortController()
    const seconds = Math.round(this.#beginTimeoutMs / 1000)
    const timer = setTimeout(
      () => controller.abort(new Error(copyOf(checkpointsCopy).beginTimedOut(seconds))),
      this.#beginTimeoutMs,
    )
    const work = repo.exclusive(async () => {
      controller.signal.throwIfAborted()
      const tree = await repo.snapshot(controller.signal)
      controller.signal.throwIfAborted()
      const commit = await repo.commit(tree, null, `dfs before ${input.turnId}`)
      await repo.updateRef(turnRef(input.threadId, input.turnId, 'before'), commit)
      return { tree, commit }
    })
    const timedOut = new Promise<never>((_, reject) => {
      controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true })
    })
    work.catch(() => {})
    timedOut.catch(() => {})
    const { tree, commit } = await Promise.race([work, timedOut]).finally(() => clearTimeout(timer))
    const createdAt = this.#now()
    this.#db
      .prepare(
        'INSERT INTO checkpoints (turn_id, thread_id, project_id, worktree, before_commit, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(input.turnId, input.threadId, input.projectId, worktree, commit, createdAt)
    const recorder = new TurnRecorder({
      before: tree,
      snapshot: () => repo.exclusive(() => repo.snapshot()),
      idleIntervalMs: this.#idleIntervalMs,
      marginMs: this.#marginMs,
      now: this.#now,
      ...(input.pluginOf ? { pluginOf: input.pluginOf } : {}),
    })
    const record = this.get(input.turnId) as CheckpointRecord
    this.#recordings.set(input.turnId, { recorder, repo, record })
    return { turnId: input.turnId, recorder } satisfies TurnRecording
  }

  async finish(recording: TurnRecording): Promise<FinishedChanges> {
    const active = this.#recordings.get(recording.turnId)
    if (!active) throw new Error(copyOf(checkpointsCopy).notRecorded)
    this.#recordings.delete(recording.turnId)
    const { points, kinds, plugins, named } = await active.recorder.finish()
    return this.#complete(active.repo, active.record, points, kinds, repoPaths(named, active.repo.workTree), plugins)
  }

  async finishUnrecorded(
    record: CheckpointRecord,
    workTree: string,
    options: { keepUnverified?: boolean } = {},
  ): Promise<FinishedChanges> {
    const repo = this.repo(record.projectId, workTree, record.worktree)
    const before = await repo.exclusive(() => repo.treeOf(record.before))
    const after = await repo.exclusive(() => repo.snapshot())
    return this.#complete(repo, record, [before, after], ['agent'], options.keepUnverified ? new Set() : null)
  }

  unfinished() {
    const rows = this.#db
      .prepare(`SELECT ${COLUMNS} FROM checkpoints WHERE finished_at IS NULL ORDER BY created_at`)
      .all() as unknown as CheckpointRow[]
    return rows.map(toRecord).filter((record) => !this.#recordings.has(record.turnId))
  }

  #complete(
    repo: ShadowRepo,
    record: CheckpointRecord,
    points: string[],
    kinds: Recording['kinds'],
    named: ReadonlySet<string> | null,
    plugins: Recording['plugins'] = [],
  ) {
    return repo.exclusive(async () => {
      const commits = [record.before]
      for (let i = 1; i < points.length; i++) {
        commits.push(
          points[i] === points[i - 1]
            ? commits[i - 1]
            : await repo.commit(points[i], commits[i - 1], `dfs ${kinds[i - 1]} ${record.turnId}`),
        )
      }
      const after = commits.at(-1) as string
      await repo.updateRef(turnRef(record.threadId, record.turnId, 'after'), after)
      const segments: Segment[] = []
      for (const segment of mergeByKind(commits, kinds)) {
        const paths = await repo.changedPaths(segment.start, segment.end)
        if (!paths.length) continue
        const last = segments.at(-1)
        if (last && last.kind === segment.kind) {
          last.end = segment.end
          last.paths = await repo.changedPaths(last.start, last.end)
        } else {
          segments.push({ ...segment, paths })
        }
      }
      const agentPaths = new Set(segments.filter((s) => s.kind === 'agent').flatMap((s) => s.paths))
      const ownerPaths = new Set(segments.filter((s) => s.kind === 'owner').flatMap((s) => s.paths))
      const writers = await pluginWriters(repo, commits, kinds, plugins)
      const files = (await repo.fileStats(record.before, after))
        .filter(
          (file) => agentPaths.has(file.path) || (file.previousPath !== null && agentPaths.has(file.previousPath)),
        )
        .map((file) => {
          const writer = writers.get(file.path) ?? (file.previousPath ? writers.get(file.previousPath) : undefined)
          if (!writer || (writer.writes && (file.previousPath || ownerPaths.has(file.path)))) return file
          return { ...file, plugin: { id: writer.id, name: writer.name } }
        })
      const ownerEdits = [...ownerPaths].filter((path) => !agentPaths.has(path)).sort()
      const uncertain = named
        ? files
            .filter((file) => !file.plugin)
            .filter((file) => !named.has(file.path) && !(file.previousPath !== null && named.has(file.previousPath)))
            .map((file) => file.path)
        : []
      this.#db
        .prepare(
          'UPDATE checkpoints SET after_commit = ?, segments = ?, files = ?, owner_edits = ?, uncertain = ?, finished_at = ? WHERE turn_id = ?',
        )
        .run(
          after,
          JSON.stringify(segments),
          JSON.stringify(files),
          JSON.stringify(ownerEdits),
          JSON.stringify(uncertain),
          this.#now(),
          record.turnId,
        )
      await repo.gc().catch(() => {})
      return { files, ownerEdits, uncertain }
    })
  }

  async forgetThread(projectId: string, threadId: string) {
    return this.#queue(projectId).run(() => dropRefs(this.#gitDir(projectId), threadRefs(threadId), this.#globalConfig))
  }

  #dropRepos(projectId: string, worktree?: string) {
    const prefix = worktree === undefined ? `${projectId}/` : `${projectId}/${worktree}`
    for (const key of [...this.#repos.keys()]) {
      if (worktree === undefined ? key.startsWith(prefix) : key === prefix) this.#repos.delete(key)
    }
  }

  async forgetWorktree(projectId: string, worktree: string) {
    this.#dropRepos(projectId, worktree)
    await this.#queue(projectId).run(() => rm(worktreeIndex(this.#gitDir(projectId), worktree), { force: true }))
  }

  async forgetProject(projectId: string): Promise<{ dir: string; error: string | null }> {
    const gitDir = this.#gitDir(projectId)
    try {
      await this.#queue(projectId).run(() => rm(gitDir, { recursive: true, force: true }))
      return { dir: gitDir, error: null }
    } catch (error) {
      return { dir: gitDir, error: projectDeleteErrorReason(error) }
    } finally {
      this.#dropRepos(projectId)
      this.#queues.delete(projectId)
    }
  }

  cancel(turnId: string) {
    this.#recordings.get(turnId)?.recorder.cancel()
    this.#recordings.delete(turnId)
  }

  async patch(record: CheckpointRecord, workTree: string, path: string) {
    if (!record.after) throw new Error(copyOf(checkpointsCopy).notReady)
    const file = record.files.find((candidate) => candidate.path === path)
    if (!file) return null
    const repo = this.repo(record.projectId, workTree, record.worktree)
    const paths = file.previousPath ? [file.previousPath, file.path] : [file.path]
    const { patch, truncated } = await repo.exclusive(() => repo.patch(record.before, record.after as string, paths))
    return { path, patch, binary: file.additions === null, truncated }
  }

  async undo<T = void>(
    record: CheckpointRecord,
    workTree: string,
    options: UndoOptions<T> = {},
  ): Promise<UndoResult<T>> {
    const repo = this.repo(record.projectId, workTree, record.worktree)
    return repo.exclusive(async () => {
      const fresh = this.get(record.turnId)
      if (!fresh?.after || fresh.undoneAt) throw new Error(copyOf(checkpointsCopy).alreadyUndone)
      const now = await repo.snapshot()
      const keep = options.keep ?? new Set<string>()
      const kept = fresh.files.filter((file) => keep.has(file.path))
      const exclude = new Set([
        ...(options.exclude ?? []),
        ...kept.flatMap((file) => (file.previousPath ? [file.path, file.previousPath] : [file.path])),
      ])
      const segments = fresh.segments.map((segment) => ({
        ...segment,
        paths: segment.paths.filter((path) => !exclude.has(path)),
      }))
      const plan = await planUndo(repo, { before: fresh.before, after: fresh.after, segments }, now)
      if (plan.conflicts.length) return { ok: false, conflicts: plan.conflicts }
      const applied = (await options.beforeApply?.()) as T
      await applyUndo(repo, workTree, fresh.before, plan.actions)
      this.#db.prepare('UPDATE checkpoints SET undone_at = ? WHERE turn_id = ?').run(this.#now(), record.turnId)
      const paths = plan.actions.map((action) => action.path)
      return { ok: true, paths, kept: kept.map((file) => file.path), applied }
    })
  }

  saveUndoResult(turnId: string, result: UndoRecord) {
    this.#db.prepare('UPDATE checkpoints SET undo_result = ? WHERE turn_id = ?').run(JSON.stringify(result), turnId)
  }

  pendingNote(threadId: string) {
    const rows = this.#db
      .prepare(
        `SELECT ${COLUMNS} FROM checkpoints WHERE thread_id = ? AND undone_at IS NOT NULL AND noted_at IS NULL ORDER BY created_at`,
      )
      .all(threadId) as unknown as CheckpointRow[]
    if (!rows.length) return null
    const records = rows.map(toRecord)
    const restored = (record: CheckpointRecord) => record.undoResult?.paths ?? record.files.map((file) => file.path)
    const files = [...new Set(records.flatMap(restored))].sort()
    const restoredFiles = new Set(files)
    const kept = [...new Set(records.flatMap((record) => record.undoResult?.kept ?? []))]
      .filter((path) => !restoredFiles.has(path))
      .sort()
    const plugins = records.flatMap((record) => record.undoResult?.plugins ?? [])
    return { turnIds: records.map((record) => record.turnId), files, kept, plugins }
  }

  markNoted(turnIds: string[]) {
    const update = this.#db.prepare('UPDATE checkpoints SET noted_at = ? WHERE turn_id = ?')
    const at = this.#now()
    for (const turnId of turnIds) update.run(at, turnId)
  }
}
