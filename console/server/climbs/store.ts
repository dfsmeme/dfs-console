import { randomUUID } from 'node:crypto'
import {
  CLIMB_ROUND_STATUSES,
  CLIMB_STATUSES,
  CLIMB_STOP_REASONS,
  type ClimbFrameView,
  type ClimbIssue,
  type ClimbRoundStatus,
  type ClimbSettings,
  type ClimbStatus,
  type ClimbStopReason,
} from '../../shared/climbs.ts'
import type { Database } from '../db.ts'
import { parseWorktree, type WorktreeRecord } from '../worktrees.ts'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS climbs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  thread_id TEXT NOT NULL REFERENCES threads (id) ON DELETE CASCADE,
  plugin TEXT NOT NULL,
  target TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  stop_reason TEXT,
  error TEXT,
  settings TEXT NOT NULL,
  scope_labels TEXT,
  improver_id TEXT NOT NULL,
  worktree TEXT,
  picked INTEGER,
  merged INTEGER,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  stopped_at INTEGER,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS climbs_by_project ON climbs (project_id, created_at);
CREATE INDEX IF NOT EXISTS climbs_by_thread ON climbs (thread_id, created_at);
CREATE TABLE IF NOT EXISTS climb_rounds (
  climb_id TEXT NOT NULL REFERENCES climbs (id) ON DELETE CASCADE,
  n INTEGER NOT NULL,
  status TEXT NOT NULL,
  commit_sha TEXT,
  changes TEXT,
  files TEXT,
  frames TEXT,
  report TEXT,
  content TEXT,
  failed INTEGER,
  problem TEXT,
  issues TEXT,
  review TEXT,
  reviewer_id TEXT,
  note TEXT,
  note_delivered INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  PRIMARY KEY (climb_id, n)
);
`

export interface ClimbRecord {
  id: string
  projectId: string
  threadId: string
  plugin: string
  target: string
  title: string
  status: ClimbStatus
  stopReason: ClimbStopReason | null
  error: string | null
  settings: ClimbSettings
  scopeLabels: Record<string, string>
  improverId: string
  worktree: WorktreeRecord | null
  picked: number | null
  merged: number | null
  createdAt: number
  startedAt: number | null
  stoppedAt: number | null
  updatedAt: number
}

export interface RoundRecord {
  climbId: string
  n: number
  status: ClimbRoundStatus
  commit: string | null
  changes: string | null
  files: string[]
  frames: ClimbFrameView[]
  report: string | null
  content: string | null
  failed: number | null
  problem: string | null
  issues: ClimbIssue[] | null
  review: string | null
  reviewerId: string | null
  note: string | null
  noteDelivered: boolean
  error: string | null
  startedAt: number
  finishedAt: number | null
}

interface ClimbRow {
  id: string
  project_id: string
  thread_id: string
  plugin: string
  target: string
  title: string
  status: string
  stop_reason: string | null
  error: string | null
  settings: string
  scope_labels: string | null
  improver_id: string
  worktree: string | null
  picked: number | null
  merged: number | null
  created_at: number
  started_at: number | null
  stopped_at: number | null
  updated_at: number
}

interface RoundRow {
  climb_id: string
  n: number
  status: string
  commit_sha: string | null
  changes: string | null
  files: string | null
  frames: string | null
  report: string | null
  content: string | null
  failed: number | null
  problem: string | null
  issues: string | null
  review: string | null
  reviewer_id: string | null
  note: string | null
  note_delivered: number
  error: string | null
  started_at: number
  finished_at: number | null
}

function parsed<T>(text: string | null, fallback: T): T {
  if (!text) return fallback
  try {
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}

function pick<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : fallback
}

function toClimb(row: ClimbRow): ClimbRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    threadId: row.thread_id,
    plugin: row.plugin,
    target: row.target,
    title: row.title,
    status: pick(row.status, CLIMB_STATUSES, 'interrupted'),
    stopReason: row.stop_reason === null ? null : pick(row.stop_reason, CLIMB_STOP_REASONS, 'failed'),
    error: row.error,
    settings: parsed(row.settings, {} as ClimbSettings),
    scopeLabels: parsed(row.scope_labels, {}),
    improverId: row.improver_id,
    worktree: parseWorktree(row.worktree),
    picked: row.picked,
    merged: row.merged,
    createdAt: row.created_at,
    startedAt: row.started_at,
    stoppedAt: row.stopped_at,
    updatedAt: row.updated_at,
  }
}

function toRound(row: RoundRow): RoundRecord {
  return {
    climbId: row.climb_id,
    n: row.n,
    status: pick(row.status, CLIMB_ROUND_STATUSES, 'interrupted'),
    commit: row.commit_sha,
    changes: row.changes,
    files: parsed(row.files, []),
    frames: parsed(row.frames, []),
    report: row.report,
    content: row.content ?? null,
    failed: row.failed,
    problem: row.problem,
    issues: row.issues === null ? null : parsed(row.issues, []),
    review: row.review,
    reviewerId: row.reviewer_id,
    note: row.note,
    noteDelivered: row.note_delivered !== 0,
    error: row.error,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  }
}

const CLIMB_FIELDS: Record<string, string> = {
  title: 'title',
  status: 'status',
  stopReason: 'stop_reason',
  error: 'error',
  settings: 'settings',
  scopeLabels: 'scope_labels',
  worktree: 'worktree',
  picked: 'picked',
  merged: 'merged',
  startedAt: 'started_at',
  stoppedAt: 'stopped_at',
}

const ROUND_FIELDS: Record<string, string> = {
  status: 'status',
  commit: 'commit_sha',
  changes: 'changes',
  files: 'files',
  frames: 'frames',
  report: 'report',
  content: 'content',
  failed: 'failed',
  problem: 'problem',
  issues: 'issues',
  review: 'review',
  reviewerId: 'reviewer_id',
  note: 'note',
  noteDelivered: 'note_delivered',
  error: 'error',
  startedAt: 'started_at',
  finishedAt: 'finished_at',
}

const JSON_FIELDS = new Set(['settings', 'scopeLabels', 'worktree', 'files', 'frames', 'issues'])

type SqlValue = string | number | null

function sqlValue(key: string, value: unknown): SqlValue {
  if (value === null || value === undefined) return null
  if (JSON_FIELDS.has(key)) return JSON.stringify(value)
  if (typeof value === 'boolean') return value ? 1 : 0
  return value as SqlValue
}

export function newClimbId() {
  return `climb_${randomUUID()}`
}

export class ClimbStore {
  readonly #db: Database

  constructor(db: Database) {
    this.#db = db
    db.exec(SCHEMA)
    const columns = db.prepare('PRAGMA table_info(climb_rounds)').all() as unknown as { name: string }[]
    if (!columns.some((column) => column.name === 'content'))
      db.exec('ALTER TABLE climb_rounds ADD COLUMN content TEXT')
  }

  create(record: Omit<ClimbRecord, 'updatedAt'>) {
    this.#db
      .prepare(
        `INSERT INTO climbs (id, project_id, thread_id, plugin, target, title, status, stop_reason, error, settings,
          scope_labels, improver_id, worktree, picked, merged, created_at, started_at, stopped_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.id,
        record.projectId,
        record.threadId,
        record.plugin,
        record.target,
        record.title,
        record.status,
        record.stopReason,
        record.error,
        JSON.stringify(record.settings),
        JSON.stringify(record.scopeLabels),
        record.improverId,
        record.worktree ? JSON.stringify(record.worktree) : null,
        record.picked,
        record.merged,
        record.createdAt,
        record.startedAt,
        record.stoppedAt,
        record.createdAt,
      )
    return this.get(record.id) as ClimbRecord
  }

  get(id: string) {
    const row = this.#db.prepare('SELECT * FROM climbs WHERE id = ?').get(id) as unknown as ClimbRow | undefined
    return row ? toClimb(row) : undefined
  }

  byImprover(threadId: string) {
    const row = this.#db.prepare('SELECT * FROM climbs WHERE improver_id = ?').get(threadId) as unknown as
      | ClimbRow
      | undefined
    return row ? toClimb(row) : undefined
  }

  byReviewer(threadId: string) {
    const row = this.#db.prepare('SELECT * FROM climb_rounds WHERE reviewer_id = ?').get(threadId) as unknown as
      | RoundRow
      | undefined
    return row ? toRound(row) : undefined
  }

  list(projectId: string) {
    const rows = this.#db
      .prepare('SELECT * FROM climbs WHERE project_id = ? ORDER BY created_at DESC')
      .all(projectId) as unknown as ClimbRow[]
    return rows.map(toClimb)
  }

  ofThread(threadId: string) {
    const rows = this.#db
      .prepare('SELECT * FROM climbs WHERE thread_id = ? ORDER BY created_at')
      .all(threadId) as unknown as ClimbRow[]
    return rows.map(toClimb)
  }

  withStatus(status: ClimbStatus) {
    const rows = this.#db.prepare('SELECT * FROM climbs WHERE status = ?').all(status) as unknown as ClimbRow[]
    return rows.map(toClimb)
  }

  update(id: string, patch: Partial<Omit<ClimbRecord, 'id' | 'projectId' | 'threadId' | 'createdAt'>>, now: number) {
    const entries = Object.entries(patch).filter(([key]) => CLIMB_FIELDS[key])
    const sets = [...entries.map(([key]) => `${CLIMB_FIELDS[key]} = ?`), 'updated_at = ?']
    const values = [...entries.map(([key, value]) => sqlValue(key, value)), now, id]
    this.#db.prepare(`UPDATE climbs SET ${sets.join(', ')} WHERE id = ?`).run(...values)
    return this.get(id)
  }

  delete(id: string) {
    this.#db.prepare('DELETE FROM climbs WHERE id = ?').run(id)
  }

  rounds(climbId: string) {
    const rows = this.#db
      .prepare('SELECT * FROM climb_rounds WHERE climb_id = ? ORDER BY n')
      .all(climbId) as unknown as RoundRow[]
    return rows.map(toRound)
  }

  round(climbId: string, n: number) {
    const row = this.#db
      .prepare('SELECT * FROM climb_rounds WHERE climb_id = ? AND n = ?')
      .get(climbId, n) as unknown as RoundRow | undefined
    return row ? toRound(row) : undefined
  }

  addRound(climbId: string, n: number, status: ClimbRoundStatus, now: number) {
    this.#db
      .prepare('INSERT INTO climb_rounds (climb_id, n, status, started_at) VALUES (?, ?, ?, ?)')
      .run(climbId, n, status, now)
    return this.round(climbId, n) as RoundRecord
  }

  updateRound(climbId: string, n: number, patch: Partial<Omit<RoundRecord, 'climbId' | 'n'>>) {
    const entries = Object.entries(patch).filter(([key]) => ROUND_FIELDS[key])
    if (!entries.length) return this.round(climbId, n)
    const sets = entries.map(([key]) => `${ROUND_FIELDS[key]} = ?`)
    const values = [...entries.map(([key, value]) => sqlValue(key, value)), climbId, n]
    this.#db.prepare(`UPDATE climb_rounds SET ${sets.join(', ')} WHERE climb_id = ? AND n = ?`).run(...values)
    return this.round(climbId, n)
  }
}
