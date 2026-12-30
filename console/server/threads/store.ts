import { randomUUID } from 'node:crypto'
import { copyOf, type Language, parseLanguage } from '@dfs/contracts'
import {
  CODEX_IMAGE_TOOL,
  type ComposerDefaults,
  type LastTurn,
  type ModelTraits,
  PERMISSION_MODES,
  type PermissionMode,
  PROVIDER_IDS,
  type ProviderId,
  remoteProjectId,
  SUBTASK_ISOLATIONS,
  SUBTASK_STATUSES,
  type SubtaskIsolation,
  type SubtaskStatus,
  type SubtaskSummary,
  type ThreadEvent,
  type ThreadItem,
  TITLE_SOURCES,
  type TitleSource,
} from '../../shared/api.ts'
import { MODEL_DEFAULT_EFFORT } from '../../shared/model-traits.ts'
import { clampTitle, ruleTitle } from '../../shared/thread-title-rule.ts'
import { storeCopy } from '../copy/threads/store.ts'
import { type Database, transaction } from '../db.ts'
import { forgetLocalHistory } from '../remote/local-history.ts'
import { RemoteStore } from '../remote/store.ts'
import { delegatedSession } from '../remote/task-protocol.ts'
import { parseWorktree, type WorktreeRecord } from '../worktrees.ts'

export interface ThreadRecord extends ModelTraits {
  codexLocal?: boolean
  codexLocalOnly?: boolean
  id: string
  projectId: string
  provider: ProviderId
  model: string
  permissionMode: PermissionMode
  providerSessionId: string | null
  title: string
  titleSource: TitleSource
  createdAt: number
  updatedAt: number
  actedAt: number
  attentionDismissedAt: number | null
  pinnedAt: number | null
  archivedAt: number | null
  parentId: string | null
  worktree: WorktreeRecord | null
  audience: string | null
  language: Language
}

export interface SubtaskRecord extends SubtaskSummary {
  threadId: string
  isolation: SubtaskIsolation
  createdAt: number
  deliveredAt: number | null
  handOff: string | null
}

interface SubtaskRow {
  id: string
  thread_id: string
  isolation: string
  status: string
  result: string | null
  created_at: number
  finished_at: number | null
  delivered_at: number | null
  hand_off: string | null
}

const SUBTASK_COLUMNS = 'id, thread_id, isolation, status, result, created_at, finished_at, delivered_at, hand_off'

const CHILD_TASKS = 'FROM threads JOIN subtasks ON subtasks.thread_id = threads.id'
const PENDING = 'subtasks.finished_at IS NOT NULL AND subtasks.delivered_at IS NULL'
const EARLIER = `preferences ON preferences.key >= 'subtask-mail:' || subtasks.id || ':'
  AND preferences.key < 'subtask-mail:' || subtasks.id || ';'`

interface ResultKey {
  id: string
  seq: number
}

function subtaskStatus(status: string): SubtaskStatus {
  return SUBTASK_STATUSES.includes(status as SubtaskStatus) ? (status as SubtaskStatus) : 'interrupted'
}

function toSubtask(row: SubtaskRow): SubtaskRecord {
  return {
    id: row.id,
    threadId: row.thread_id,
    isolation: SUBTASK_ISOLATIONS.includes(row.isolation as SubtaskIsolation)
      ? (row.isolation as SubtaskIsolation)
      : 'shared',
    status: subtaskStatus(row.status),
    result: row.result,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
    deliveredAt: row.delivered_at,
    handOff: row.hand_off,
  }
}

export interface SubtaskResultSource {
  started: number
  seq: number
  turnId: string
  text: string
}

export interface StoredItem {
  seq: number
  itemId: string
  turnId: string
  at: number
  item: ThreadItem
}

interface ThreadRow {
  codex_local?: string | null
  id: string
  project_id: string
  provider: string
  model: string
  permission_mode: string
  provider_session_id: string | null
  title: string
  created_at: number
  updated_at: number
  effort: string | null
  fast: number
  ultracode: number
  pinned_at: number | null
  archived_at: number | null
  parent_id: string | null
  worktree: string | null
  audience: string | null
  language: string | null
  acted_at: number | null
  title_source: string | null
  attention_dismissed_at: number | null
}

interface EventRow {
  seq: number
  thread_id: string
  kind: string
  item_id: string
  data: string
  at: number
}

export type NewEvent = Omit<ThreadEvent, 'seq' | 'threadId' | 'at'>

const THREAD_COLUMNS =
  'id, project_id, provider, model, permission_mode, provider_session_id, title, created_at, updated_at, effort, fast, ultracode, pinned_at, archived_at, parent_id, worktree, audience, language, acted_at, title_source, attention_dismissed_at'

const CODEX_LOCAL = `CASE WHEN threads.provider = 'codex' THEN
  (SELECT value FROM preferences WHERE key = 'codex-local:' || threads.id) END AS codex_local`

const ENDED_TURNS = "('completed', 'failed', 'interrupted')"

const RESULT_SEQ = `coalesce((SELECT seq FROM events WHERE thread_id = subtasks.thread_id
  AND kind = 'turn' AND json_extract(data, '$.body.type') IN ${ENDED_TURNS} ORDER BY seq DESC LIMIT 1), 0)`

const DEFAULTS_KEY = 'composer-defaults'

export function newThreadId() {
  return `thr_${randomUUID()}`
}

export function isProviderId(value: unknown): value is ProviderId {
  return PROVIDER_IDS.includes(value as ProviderId)
}

export function isPermissionMode(value: unknown): value is PermissionMode {
  return PERMISSION_MODES.includes(value as PermissionMode)
}

function toThread(row: ThreadRow): ThreadRecord {
  return {
    id: row.id,
    ...(row.codex_local ? { codexLocalOnly: true, codexLocal: row.codex_local === 'local' } : {}),
    projectId: row.project_id,
    provider: isProviderId(row.provider) ? row.provider : 'claude',
    model: row.model,
    permissionMode: isPermissionMode(row.permission_mode) ? row.permission_mode : 'supervised',
    providerSessionId: row.provider_session_id,
    title: row.title,
    titleSource: TITLE_SOURCES.includes(row.title_source as TitleSource) ? (row.title_source as TitleSource) : 'owner',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    actedAt: row.acted_at ?? row.updated_at,
    attentionDismissedAt: row.attention_dismissed_at ?? null,
    effort: row.effort || null,
    fast: row.fast === 1,
    ultracode: row.ultracode === 1,
    pinnedAt: row.pinned_at ?? null,
    archivedAt: row.archived_at ?? null,
    parentId: row.parent_id ?? null,
    worktree: parseWorktree(row.worktree ?? null),
    audience: row.audience || null,
    language: parseLanguage(row.language) ?? 'zh',
  }
}

function efforts(value: unknown): Partial<Record<ProviderId, string>> {
  if (!value || typeof value !== 'object') return {}
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [ProviderId, string] => isProviderId(entry[0]) && typeof entry[1] === 'string' && !!entry[1],
    ),
  )
}

function toEvent(row: EventRow): ThreadEvent {
  const stored = JSON.parse(row.data) as { turnId: string; body: unknown }
  return {
    seq: row.seq,
    threadId: row.thread_id,
    kind: row.kind,
    itemId: row.item_id,
    turnId: stored.turnId,
    at: row.at,
    data: stored.body,
  } as ThreadEvent
}

export { clampTitle }

export function titleFrom(text: string) {
  return ruleTitle(text, copyOf(storeCopy).newThread)
}

function lastTurnOf(event: ThreadEvent): LastTurn | null {
  if (event.kind !== 'turn') return null
  const data = event.data
  if (data.type === 'completed') return { seq: event.seq, outcome: 'completed', endedAt: event.at }
  if (data.type === 'interrupted') return { seq: event.seq, outcome: 'stopped', endedAt: event.at }
  if (data.type === 'failed')
    return {
      seq: event.seq,
      outcome: 'failed',
      endedAt: event.at,
      error: data.error,
      ...(data.failure ? { failure: data.failure } : {}),
    }
  return null
}

const CARD_TITLE_SEPARATOR = ' · '

function cardSubject(title: string) {
  const parts = title
    .split(CARD_TITLE_SEPARATOR)
    .map((part) => part.trim())
    .filter(Boolean)
  return parts.length >= 2 ? parts[1] : title
}

export function threadTitle(text: string, card?: { title: string } | null) {
  if (text.trim() || !card) return titleFrom(text)
  return titleFrom(cardSubject(card.title))
}

export class StaleMail extends Error {}

export class ThreadStore {
  readonly #db: Database
  readonly #remote: RemoteStore
  readonly #insertEvent
  readonly #getThread
  readonly #getSubtask
  readonly #hasResults
  readonly #getResults
  readonly #resultSources
  readonly #lastTurn
  readonly #updateSubtask
  readonly #lastTurns = new Map<string, LastTurn | null>()

  constructor(db: Database, remote = new RemoteStore(db)) {
    this.#db = db
    this.#remote = remote
    this.#insertEvent = db.prepare('INSERT INTO events (thread_id, kind, item_id, data, at) VALUES (?, ?, ?, ?, ?)')
    this.#getThread = db.prepare(`SELECT ${THREAD_COLUMNS}, ${CODEX_LOCAL} FROM threads WHERE id = ?`)
    this.#getSubtask = db.prepare(`SELECT ${SUBTASK_COLUMNS} FROM subtasks WHERE thread_id = ?`)
    this.#hasResults = db.prepare(`SELECT 1 ${CHILD_TASKS} LEFT JOIN ${EARLIER}
      WHERE threads.parent_id = ? AND ((${PENDING}) OR preferences.key IS NOT NULL) LIMIT 1`)
    const source =
      'subtasks.id, subtasks.hand_off, threads.id AS thread_id, threads.title, threads.worktree, threads.created_at AS created, threads.rowid AS position'
    this.#getResults = db.prepare(`SELECT ${source}, subtasks.status, subtasks.result, ${RESULT_SEQ} AS seq
      ${CHILD_TASKS} WHERE threads.parent_id = ? AND ${PENDING}
      UNION ALL SELECT ${source}, preferences.value ->> 'status', preferences.value ->> 'result', preferences.value ->> 'seq'
      ${CHILD_TASKS} CROSS JOIN ${EARLIER} WHERE threads.parent_id = ?
      ORDER BY created, position, seq`)
    this.#resultSources = db.prepare(`
      SELECT ended.seq, first.seq AS started, ended.item_id AS turnId, first.data ->> '$.body.text' AS text
      FROM json_each(?) batch
      CROSS JOIN events ended ON ended.seq = (batch.value ->> 'seq')
      CROSS JOIN subtasks ON subtasks.id = (batch.value ->> 'id') AND subtasks.thread_id = ended.thread_id
      CROSS JOIN threads child ON child.id = ended.thread_id
      CROSS JOIN events first ON first.seq = (
        SELECT seq FROM events WHERE thread_id = child.id AND seq < ended.seq
          AND kind = 'item' AND item_id = 'user:' || ended.item_id ORDER BY seq DESC LIMIT 1)
      WHERE child.parent_id = ? AND child.project_id = ? AND subtasks.hand_off IS NULL
        AND ended.kind = 'turn' AND (json_extract(ended.data, '$.body.type') IN ${ENDED_TURNS}
          OR (batch.value ->> 'question' = 1 AND ended.data ->> '$.body.type' IN ('started', 'retrying')))
        AND first.data ->> '$.body.type' = 'user' AND first.data ->> '$.turnId' = ended.item_id
        AND first.data ->> '$.body.subtaskOrigin.parentId' = child.parent_id
        AND first.data ->> '$.body.subtaskOrigin.taskId' = subtasks.id
        AND first.data ->> '$.body.from' IS NULL
    `)
    this.#lastTurn = db.prepare(
      `SELECT seq, thread_id, kind, item_id, data, at FROM events WHERE thread_id = ? AND seq <= ? AND kind = 'turn' AND json_extract(data, '$.body.type') IN ${ENDED_TURNS} ORDER BY seq DESC LIMIT 1`,
    )
    this.#updateSubtask = db.prepare(`UPDATE subtasks SET status = coalesce(?, status), result = iif(?, ?, result),
      finished_at = iif(?, ?, finished_at), delivered_at = ? WHERE id = ?`)
  }

  create(input: {
    projectId: string
    provider: ProviderId
    model: string
    permissionMode: PermissionMode
    traits: ModelTraits
    title: string
    titleSource?: TitleSource
    providerSessionId: string | null
    parentId?: string | null
    worktree?: WorktreeRecord | null
    audience?: string | null
    language?: Language
    id?: string
    now?: number
  }): ThreadRecord {
    const now = input.now ?? Date.now()
    const thread: ThreadRecord = {
      id: input.id ?? newThreadId(),
      projectId: input.projectId,
      provider: input.provider,
      model: input.model,
      permissionMode: input.permissionMode,
      providerSessionId: input.providerSessionId,
      title: input.title,
      titleSource: input.titleSource ?? 'rule',
      createdAt: now,
      updatedAt: now,
      actedAt: now,
      attentionDismissedAt: null,
      pinnedAt: null,
      archivedAt: null,
      parentId: input.parentId ?? null,
      worktree: input.worktree ?? null,
      audience: input.audience ?? null,
      language: input.language ?? 'zh',
      ...input.traits,
    }
    this.#db
      .prepare(
        `INSERT INTO threads (${THREAD_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        thread.id,
        thread.projectId,
        thread.provider,
        thread.model,
        thread.permissionMode,
        thread.providerSessionId,
        thread.title,
        thread.createdAt,
        thread.updatedAt,
        thread.effort,
        thread.fast ? 1 : 0,
        thread.ultracode ? 1 : 0,
        thread.pinnedAt,
        thread.archivedAt,
        thread.parentId,
        thread.worktree ? JSON.stringify(thread.worktree) : null,
        thread.audience,
        thread.language,
        thread.actedAt,
        thread.titleSource,
        thread.attentionDismissedAt,
      )
    this.#lastTurns.set(thread.id, null)
    return thread
  }

  get(id: string) {
    const row = this.#getThread.get(id) as ThreadRow | undefined
    return row ? toThread(row) : undefined
  }

  list(projectId: string) {
    const rows = this.#db
      .prepare(
        `SELECT ${THREAD_COLUMNS}, ${CODEX_LOCAL} FROM threads WHERE project_id = ? ORDER BY updated_at DESC, created_at DESC`,
      )
      .all(projectId) as unknown as ThreadRow[]
    return rows.map(toThread)
  }

  all(projectId?: string) {
    const query = `SELECT threads.*, ${CODEX_LOCAL}, seen_at, subtasks.id AS task_id, status, result, finished_at
      FROM threads LEFT JOIN thread_seen ON thread_seen.thread_id = threads.id
      LEFT JOIN subtasks ON subtasks.thread_id = threads.id`
    const rows =
      projectId === undefined
        ? this.#db.prepare(query).all()
        : this.#db.prepare(`${query} WHERE project_id = ? ORDER BY updated_at DESC, threads.rowid DESC`).all(projectId)
    type Listed = ThreadRow &
      Pick<SubtaskRow, 'status' | 'result' | 'finished_at'> & {
        seen_at: number | null
        task_id: string | null
      }
    return (rows as unknown as Listed[]).map((row) => ({
      ...toThread(row),
      seenAt: row.seen_at,
      subtask: row.task_id
        ? { id: row.task_id, status: subtaskStatus(row.status), result: row.result, finishedAt: row.finished_at }
        : undefined,
    }))
  }

  updateSettings(id: string, settings: { model: string; permissionMode: PermissionMode } & ModelTraits) {
    this.#db
      .prepare('UPDATE threads SET model = ?, permission_mode = ?, effort = ?, fast = ?, ultracode = ? WHERE id = ?')
      .run(
        settings.model,
        settings.permissionMode,
        settings.effort,
        settings.fast ? 1 : 0,
        settings.ultracode ? 1 : 0,
        id,
      )
  }

  rename(id: string, title: string, source: TitleSource) {
    if (this.#remote.closedThread(id)) return false
    this.#db.prepare('UPDATE threads SET title = ?, title_source = ? WHERE id = ?').run(title, source, id)
    return true
  }

  act(id: string, now = Date.now()) {
    this.#db.prepare('UPDATE threads SET acted_at = ? WHERE id = ?').run(now, id)
  }

  dismissAttention(id: string, now = Date.now()) {
    this.#db.prepare('UPDATE threads SET attention_dismissed_at = ? WHERE id = ?').run(now, id)
  }

  seenAt(id: string) {
    const row = this.#db.prepare('SELECT seen_at FROM thread_seen WHERE thread_id = ?').get(id) as
      | { seen_at: number }
      | undefined
    return row?.seen_at ?? null
  }

  setSeen(id: string, at: number) {
    this.#db
      .prepare(
        'INSERT INTO thread_seen (thread_id, seen_at) VALUES (?, ?) ON CONFLICT(thread_id) DO UPDATE SET seen_at = excluded.seen_at',
      )
      .run(id, at)
  }

  lastTurn(threadId: string, through?: number): LastTurn | null {
    const cached = through === undefined ? this.#lastTurns.get(threadId) : undefined
    if (cached !== undefined) return cached
    const event = this.lastOutcome(threadId, through)
    const last = event ? lastTurnOf(event) : null
    if (through === undefined) this.#lastTurns.set(threadId, last)
    return last
  }

  setPinned(id: string, at: number | null) {
    this.#db.prepare('UPDATE threads SET pinned_at = ? WHERE id = ?').run(at, id)
  }

  setArchived(id: string, at: number | null) {
    this.#db.prepare('UPDATE threads SET archived_at = ? WHERE id = ?').run(at, id)
  }

  worktreeUsers(owner: string) {
    const rows = this.#db
      .prepare(`SELECT ${THREAD_COLUMNS}, ${CODEX_LOCAL} FROM threads WHERE json_extract(worktree, '$.owner') = ?`)
      .all(owner) as unknown as ThreadRow[]
    return rows.map(toThread)
  }

  children(parentId: string) {
    const rows = this.#db
      .prepare(`SELECT ${THREAD_COLUMNS}, ${CODEX_LOCAL} FROM threads WHERE parent_id = ? ORDER BY created_at`)
      .all(parentId) as unknown as ThreadRow[]
    return rows.map(toThread)
  }

  setCodexSource(thread: ThreadRecord, local: boolean | null) {
    const key = `codex-local:${thread.id}`
    if (local === null) this.#db.prepare('DELETE FROM preferences WHERE key = ?').run(key)
    else
      this.#db
        .prepare('INSERT OR REPLACE INTO preferences(key,value) VALUES (?,?)')
        .run(key, local ? 'local' : 'returning')
    thread.codexLocal = local === true
    thread.codexLocalOnly = local !== null
  }

  delete(id: string) {
    return transaction(this.#db, () => {
      this.resumeMail(id)
      this.#db.prepare('DELETE FROM preferences WHERE key = ?').run(`codex-local:${id}`)
      const orphans = this.children(id).map((child) => child.id)
      this.#db
        .prepare(`DELETE FROM preferences WHERE key IN (
        SELECT preferences.key ${CHILD_TASKS} CROSS JOIN ${EARLIER} WHERE threads.id = ? OR threads.parent_id = ?
      )`)
        .run(id, id)
      this.#db.prepare('DELETE FROM subtasks WHERE thread_id IN (SELECT id FROM threads WHERE parent_id = ?)').run(id)
      this.#db.prepare('UPDATE threads SET parent_id = NULL WHERE parent_id = ?').run(id)
      this.#db.prepare('DELETE FROM subtasks WHERE thread_id = ?').run(id)
      this.#db.prepare('DELETE FROM events WHERE thread_id = ?').run(id)
      this.#db.prepare('DELETE FROM checkpoints WHERE thread_id = ?').run(id)
      this.#db.prepare('DELETE FROM thread_seen WHERE thread_id = ?').run(id)
      forgetLocalHistory(this.#db, id)
      this.#db.prepare('DELETE FROM threads WHERE id = ?').run(id)
      this.#lastTurns.delete(id)
      return orphans
    })
  }

  createSubtask(input: {
    threadId: string
    isolation: SubtaskIsolation
    handOff?: string | null
    now: number
  }): SubtaskRecord {
    const record: SubtaskRecord = {
      id: `task_${randomUUID()}`,
      threadId: input.threadId,
      isolation: input.isolation,
      status: 'running',
      result: null,
      createdAt: input.now,
      finishedAt: null,
      deliveredAt: null,
      handOff: input.handOff ?? null,
    }
    this.#db
      .prepare(`INSERT INTO subtasks (${SUBTASK_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(
        record.id,
        record.threadId,
        record.isolation,
        record.status,
        null,
        record.createdAt,
        null,
        null,
        record.handOff,
      )
    return record
  }

  subtask(id: string) {
    const row = this.#db.prepare(`SELECT ${SUBTASK_COLUMNS} FROM subtasks WHERE id = ?`).get(id) as
      | SubtaskRow
      | undefined
    return row ? toSubtask(row) : undefined
  }

  subtaskOf(threadId: string) {
    const row = this.#getSubtask.get(threadId) as SubtaskRow | undefined
    return row ? toSubtask(row) : undefined
  }

  resultSources(parent: ThreadRecord, keys: ResultKey[]) {
    const sources = new Map<number, SubtaskResultSource>()
    if (!keys.length) return sources
    const rows = this.#resultSources.all(
      JSON.stringify(keys),
      parent.id,
      parent.projectId,
    ) as unknown as SubtaskResultSource[]
    for (const row of rows) sources.set(row.seq, row)
    return sources
  }

  pauseMail(parents: string[]) {
    const row = this.#db
      .prepare(`INSERT OR REPLACE INTO preferences(key,value)
      SELECT 'subtask-stop:' || value, (SELECT coalesce(MAX(seq), 0) FROM events) FROM json_each(?) RETURNING value`)
      .get(JSON.stringify(parents))
    return Number(row?.value ?? 0)
  }

  mailBoundary(parentId: string) {
    const row = this.#db.prepare('SELECT value FROM preferences WHERE key = ?').get(`subtask-stop:${parentId}`)
    return Number(row?.value ?? 0)
  }

  resumeMail(parentId: string) {
    this.#db.prepare('DELETE FROM preferences WHERE key = ?').run(`subtask-stop:${parentId}`)
  }

  hasResults(parentId: string) {
    return Boolean(this.#hasResults.get(parentId))
  }

  restartSubtask(record: SubtaskRecord, inlineLimit: number) {
    const start = () =>
      this.updateSubtask(record.id, { status: 'running', result: null, finishedAt: null, deliveredAt: null })
    if (record.finishedAt === null || record.deliveredAt !== null) return start()
    const last = this.lastOutcome(record.threadId)
    const seq = last?.seq ?? 0
    const result = record.result?.slice(0, inlineLimit + 1) ?? null
    transaction(this.#db, () => {
      this.#db
        .prepare('INSERT INTO preferences (key, value) VALUES (?, ?)')
        .run(
          `subtask-mail:${record.id}:${seq}`,
          JSON.stringify({ seq, turnId: last?.turnId, status: record.status, result }),
        )
      start()
    })
  }

  pendingResults(parentId: string) {
    const rows = this.#getResults.all(parentId, parentId) as unknown as (Pick<
      SubtaskRow,
      'id' | 'thread_id' | 'hand_off' | 'status' | 'result'
    > &
      Pick<ThreadRow, 'title' | 'worktree'> & { seq: number })[]
    return rows.map((row) => ({
      child: { id: row.thread_id, title: row.title, worktree: parseWorktree(row.worktree) },
      record: { id: row.id, handOff: row.hand_off, status: subtaskStatus(row.status), result: row.result },
      seq: row.seq,
    }))
  }

  submitResults(keys: ResultKey[]) {
    if (!keys.length) return
    const batch = JSON.stringify(keys)
    transaction(this.#db, () => {
      const marked = this.#db
        .prepare(`UPDATE subtasks SET delivered_at = -1 - batch.seq
        FROM (SELECT value ->> 'id' AS task, value ->> 'seq' AS seq FROM json_each(?)) AS batch
        WHERE subtasks.id = batch.task AND ${PENDING} AND batch.seq = ${RESULT_SEQ}`)
        .run(batch)
      if (marked.changes === keys.length) return
      const earlier = this.#db
        .prepare(`DELETE FROM preferences WHERE key IN (
        SELECT 'subtask-mail:' || (value ->> 'id') || ':' || (value ->> 'seq') FROM json_each(?)
      )`)
        .run(batch)
      if (Number(marked.changes) + Number(earlier.changes) !== keys.length)
        throw new StaleMail(copyOf(storeCopy).staleMail)
    })
  }

  confirmResults(keys: ResultKey[], now: number) {
    if (!keys.length) return
    this.#db
      .prepare(`UPDATE subtasks SET delivered_at = ? WHERE (id, delivered_at) IN (
      SELECT value ->> 'id', -1 - (value ->> 'seq') FROM json_each(?)
    )`)
      .run(now, JSON.stringify(keys))
  }

  readEarlier(id: string, turnIds: string[], repliesOnly = false) {
    if (!turnIds.length) return
    this.#db
      .prepare(`DELETE FROM preferences WHERE key >= ? AND key < ?
       AND (? = 0 OR value ->> 'status' = 'completed') AND json_extract(value, '$.turnId') IN (SELECT value FROM json_each(?))`)
      .run(`subtask-mail:${id}:`, `subtask-mail:${id};`, Number(repliesOnly), JSON.stringify(turnIds))
  }

  recoverSubtasks() {
    this.#db
      .prepare(`DELETE FROM preferences WHERE key GLOB 'subtask-stop:thr_*'
      AND NOT EXISTS (SELECT 1 FROM threads WHERE id = substr(key, length('subtask-stop:') + 1))`)
      .run()
    this.#db
      .prepare(`DELETE FROM preferences WHERE key GLOB 'subtask-mail:task_*:[0-9]*'
      AND NOT EXISTS (SELECT 1 FROM subtasks WHERE id =
        substr(key, length('subtask-mail:') + 1, instr(substr(key, length('subtask-mail:') + 1), ':') - 1))`)
      .run()
    return this.#db
      .prepare("SELECT id, thread_id AS threadId FROM subtasks WHERE status = 'running'")
      .all() as unknown as Pick<SubtaskRecord, 'id' | 'threadId'>[]
  }

  updateSubtask(
    id: string,
    patch: Pick<SubtaskRecord, 'deliveredAt'> & Partial<Pick<SubtaskRecord, 'status' | 'result' | 'finishedAt'>>,
  ) {
    this.#updateSubtask.run(
      patch.status ?? null,
      Number(patch.result !== undefined),
      patch.result ?? null,
      Number(patch.finishedAt !== undefined),
      patch.finishedAt ?? null,
      patch.deliveredAt,
      id,
    )
  }

  hasNewItems(threadId: string, seq: number) {
    return Boolean(
      this.#db
        .prepare("SELECT 1 FROM events WHERE thread_id = ? AND seq > ? AND kind = 'item' LIMIT 1")
        .get(threadId, seq),
    )
  }

  threadItems(threadId: string): StoredItem[] {
    const rows = this.#db
      .prepare(
        `SELECT events.seq, events.thread_id, events.kind, events.item_id, events.data, events.at FROM events
        JOIN (SELECT item_id, MIN(seq) AS first, MAX(seq) AS last FROM events WHERE thread_id = ? AND kind = 'item' GROUP BY item_id) AS items
        ON events.seq = items.last ORDER BY items.first`,
      )
      .all(threadId) as unknown as EventRow[]
    return rows.flatMap((row) => {
      const event = toEvent(row)
      return event.kind === 'item'
        ? [{ seq: event.seq, itemId: event.itemId, turnId: event.turnId, at: event.at, item: event.data }]
        : []
    })
  }

  turnReply(threadId: string, turnId: string) {
    const rows = this.#db
      .prepare(
        "SELECT seq, thread_id, kind, item_id, data, at FROM events WHERE thread_id = ? AND kind = 'item' AND json_extract(data, '$.turnId') = ? AND json_extract(data, '$.body.type') = 'assistant' ORDER BY seq DESC LIMIT 1",
      )
      .get(threadId, turnId) as EventRow | undefined
    if (!rows) return null
    const event = toEvent(rows)
    return event.kind === 'item' && event.data.type === 'assistant' ? event.data.text.trim() || null : null
  }

  firstMessage(threadId: string) {
    const row = this.#db
      .prepare(
        "SELECT seq, thread_id, kind, item_id, data, at FROM events WHERE thread_id = ? AND kind = 'item' AND json_extract(data, '$.body.type') = 'user' ORDER BY seq LIMIT 1",
      )
      .get(threadId) as EventRow | undefined
    if (!row) return null
    const event = toEvent(row)
    if (event.kind !== 'item' || event.data.type !== 'user') return null
    const cards = [...(event.data.cards ?? []), ...(event.data.card ? [event.data.card] : [])]
    return { text: event.data.text, cards: cards.map((card) => card.title).filter(Boolean) }
  }

  firstReply(threadId: string) {
    const row = this.#db
      .prepare(
        "SELECT seq, thread_id, kind, item_id, data, at FROM events WHERE thread_id = ? AND kind = 'item' AND json_extract(data, '$.body.type') = 'assistant' AND trim(json_extract(data, '$.body.text')) <> '' ORDER BY seq LIMIT 1",
      )
      .get(threadId) as EventRow | undefined
    if (!row) return null
    const event = toEvent(row)
    return event.kind === 'item' && event.data.type === 'assistant' ? event.data.text.trim() : null
  }

  lastReply(threadId: string) {
    const through = this.#remote.readThrough(threadId)
    const row = this.#db
      .prepare(
        "SELECT seq, thread_id, kind, item_id, data, at FROM events WHERE thread_id = ? AND seq <= ? AND kind = 'item' AND json_extract(data, '$.body.type') = 'assistant' AND trim(json_extract(data, '$.body.text')) <> '' ORDER BY seq DESC LIMIT 1",
      )
      .get(threadId, through) as EventRow | undefined
    if (!row) return null
    const event = toEvent(row)
    return event.kind === 'item' && event.data.type === 'assistant' ? event.data.text.trim() : null
  }

  lastOutcome(threadId: string, through = Number.MAX_SAFE_INTEGER) {
    const row = this.#lastTurn.get(threadId, through) as EventRow | undefined
    const event = row && toEvent(row)
    return event?.kind === 'turn' ? event : null
  }

  latestFailureId(threadId: string) {
    const row = this.#db
      .prepare(
        "SELECT item_id, json_extract(data, '$.body.type') AS type FROM events WHERE thread_id = ? AND kind = 'turn' AND json_extract(data, '$.body.type') IN ('started','failed','completed','interrupted') ORDER BY seq DESC LIMIT 1",
      )
      .get(threadId) as { item_id: string; type: string } | undefined
    return row?.type === 'failed' ? row.item_id : undefined
  }

  setProviderSession(id: string, sessionId: string | null) {
    this.#db.prepare('UPDATE threads SET provider_session_id = ? WHERE id = ?').run(sessionId, id)
  }

  hasProviderSession(provider: ProviderId, sessionId: string) {
    const query = 'SELECT 1 FROM threads WHERE provider = ? AND provider_session_id = ? COLLATE NOCASE LIMIT 1'
    return this.#db.prepare(query).get(provider, sessionId) !== undefined
  }

  touch(id: string, now = Date.now()) {
    this.#db.prepare('UPDATE threads SET updated_at = ? WHERE id = ?').run(now, id)
  }

  append(thread: string | ThreadRecord, event: NewEvent, now = Date.now()): ThreadEvent {
    const threadId = typeof thread === 'string' ? thread : thread.id
    if (typeof thread === 'string') this.#remote.expireThread(thread)
    else this.#remote.expireProject(thread.projectId)
    const data = JSON.stringify({ turnId: event.turnId, body: event.data })
    const result = this.#insertEvent.run(threadId, event.kind, event.itemId, data, now)
    const appended = { ...event, seq: Number(result.lastInsertRowid), threadId, at: now } as ThreadEvent
    const ended = lastTurnOf(appended)
    if (ended) this.#lastTurns.set(threadId, ended)
    return appended
  }

  dropSnapshots(threadId: string, itemId: string, seqs: readonly number[]) {
    this.#db
      .prepare(
        `DELETE FROM events WHERE seq IN (SELECT value FROM json_each(?))
          AND thread_id = ? AND kind = 'item' AND item_id = ?`,
      )
      .run(JSON.stringify(seqs), threadId, itemId)
  }

  imageReferences(hash: string) {
    return this.#db
      .prepare(`SELECT t.id, t.project_id AS projectId, min(e.seq) AS seq FROM events e JOIN threads t ON t.id=e.thread_id
        WHERE e.kind='item' AND instr(e.data,?)>0 AND (
          EXISTS (SELECT 1 FROM json_each(e.data,'$.body.images') image
            WHERE image.type='object' AND json_extract(image.value,'$.hash')=?)
          OR EXISTS (SELECT 1 FROM json_each(e.data,'$.body.cards') card, json_each(card.value,'$.images') image
            WHERE image.type='object' AND json_extract(image.value,'$.hash')=?)
        ) GROUP BY t.id`)
      .all(hash, hash, hash) as unknown as { id: string; projectId: string; seq: number }[]
  }

  generatedImage(projectId: string, hash: string) {
    return (
      this.#db
        .prepare(`SELECT 1 FROM events e JOIN threads t ON t.id=e.thread_id
        WHERE t.project_id=? AND e.kind='item' AND instr(e.data,?)>0
          AND json_extract(e.data,'$.body.type')='tool' AND json_extract(e.data,'$.body.name')=?
          AND EXISTS (SELECT 1 FROM json_each(e.data,'$.body.images') image
            WHERE image.type='object' AND json_extract(image.value,'$.hash')=?)
        LIMIT 1`)
        .get(projectId, hash, CODEX_IMAGE_TOOL, hash) !== undefined
    )
  }

  eventsAfter(threadId: string, seq: number) {
    const rows = this.#db
      .prepare(
        'SELECT seq, thread_id, kind, item_id, data, at FROM events WHERE thread_id = ? AND seq > ? ORDER BY seq',
      )
      .all(threadId, seq) as unknown as EventRow[]
    return rows.map(toEvent)
  }

  acknowledgedEvents(threadId: string, seqs: number[]) {
    const rows = this.#db
      .prepare(
        `SELECT seq, thread_id, kind, item_id, data, at FROM json_each(?) AS ids
       JOIN events ON events.seq = ids.value WHERE thread_id = ? ORDER BY ids.key`,
      )
      .all(JSON.stringify(seqs), threadId) as unknown as EventRow[]
    return rows.map(toEvent)
  }

  backlog(threadId: string, seq: number) {
    return this.#backlog(threadId, seq, this.#remote.readThrough(threadId))
  }

  delegatedBacklog(session: string, projectId: string) {
    if (!delegatedSession(session) || this.get(session)?.projectId !== remoteProjectId(session, projectId)) return []
    const rows = this.#db
      .prepare(
        `WITH recent AS (
          SELECT MAX(seq) AS seq FROM events WHERE thread_id = ? AND kind = 'item' GROUP BY item_id
          UNION ALL
          SELECT seq FROM events WHERE thread_id = ? AND kind <> 'item'
          ORDER BY seq DESC LIMIT 200
        )
        SELECT events.seq, thread_id, kind, item_id, data, at FROM recent JOIN events USING (seq) ORDER BY events.seq`,
      )
      .all(session, session) as unknown as EventRow[]
    return rows.map(toEvent)
  }

  #backlog(threadId: string, seq: number, through: number) {
    const rows = this.#db
      .prepare(
        `WITH items AS (
          SELECT MIN(seq) AS position, MAX(seq) AS latest FROM events
          WHERE thread_id = ? AND seq > ? AND seq <= ? AND kind = 'item' GROUP BY item_id
        )
        SELECT events.seq, thread_id, kind, item_id, data, at, items.position FROM items JOIN events ON events.seq = items.latest
        UNION ALL
        SELECT seq, thread_id, kind, item_id, data, at, seq AS position FROM events WHERE thread_id = ? AND seq > ? AND seq <= ? AND kind <> 'item'
        ORDER BY position`,
      )
      .all(threadId, seq, through, threadId, seq, through) as unknown as EventRow[]
    return rows.map(toEvent)
  }

  lifecycleEvents() {
    const rows = this.#db
      .prepare(
        "SELECT seq, thread_id, kind, item_id, data, at FROM events WHERE kind IN ('turn', 'approval') ORDER BY seq",
      )
      .all() as unknown as EventRow[]
    return rows.map(toEvent)
  }

  latestItems(itemIdPrefix: string) {
    const rows = this.#db
      .prepare(
        "SELECT seq, thread_id, kind, item_id, data, at FROM events WHERE kind = 'item' AND substr(item_id, 1, ?) = ? AND seq IN (SELECT MAX(seq) FROM events WHERE kind = 'item' AND substr(item_id, 1, ?) = ? GROUP BY thread_id, item_id) ORDER BY seq",
      )
      .all(itemIdPrefix.length, itemIdPrefix, itemIdPrefix.length, itemIdPrefix) as unknown as EventRow[]
    return rows.map(toEvent).filter((event) => event.kind === 'item')
  }

  turnIds(threadId: string) {
    const rows = this.#db
      .prepare(
        "SELECT item_id FROM events WHERE thread_id = ? AND kind = 'turn' AND json_extract(data, '$.body.type') = 'started' ORDER BY seq",
      )
      .all(threadId) as unknown as { item_id: string }[]
    return rows.map((row) => row.item_id)
  }

  threadOfTurn(turnId: string) {
    const row = this.#db
      .prepare(
        "SELECT thread_id FROM events WHERE kind = 'turn' AND item_id = ? AND json_extract(data, '$.body.type') = 'started' LIMIT 1",
      )
      .get(turnId) as { thread_id: string } | undefined
    return row?.thread_id ?? null
  }

  toldScopes(threadId: string) {
    const row = this.#db
      .prepare(
        "SELECT json_extract(data, '$.body.toldScopes') AS scopes FROM events WHERE thread_id = ? AND kind = 'item' AND json_extract(data, '$.body.type') = 'user' AND json_extract(data, '$.body.toldScopes') IS NOT NULL ORDER BY seq DESC LIMIT 1",
      )
      .get(threadId) as { scopes: unknown } | undefined
    return typeof row?.scopes === 'string' ? row.scopes : null
  }

  hasTurns(threadId: string) {
    return Boolean(this.#db.prepare("SELECT 1 FROM events WHERE thread_id = ? AND kind = 'turn' LIMIT 1").get(threadId))
  }

  defaults(): ComposerDefaults {
    const row = this.#db.prepare('SELECT value FROM preferences WHERE key = ?').get(DEFAULTS_KEY) as
      | { value: string }
      | undefined
    const fallback: ComposerDefaults = { provider: 'claude', permissionMode: 'supervised', models: {}, efforts: {} }
    if (!row) return fallback
    try {
      const parsed = JSON.parse(row.value) as Partial<ComposerDefaults>
      return {
        provider: isProviderId(parsed.provider) ? parsed.provider : fallback.provider,
        permissionMode: isPermissionMode(parsed.permissionMode) ? parsed.permissionMode : fallback.permissionMode,
        models: typeof parsed.models === 'object' && parsed.models ? parsed.models : {},
        efforts: efforts(parsed.efforts),
      }
    } catch {
      return fallback
    }
  }

  remember(choice: { provider: ProviderId; model: string; permissionMode: PermissionMode; effort?: string | null }) {
    const current = this.defaults()
    const efforts = { ...current.efforts }
    if (choice.effort !== undefined) efforts[choice.provider] = choice.effort ?? MODEL_DEFAULT_EFFORT
    const next: ComposerDefaults = {
      provider: choice.provider,
      permissionMode: choice.permissionMode,
      models: choice.model ? { ...current.models, [choice.provider]: choice.model } : current.models,
      efforts,
    }
    this.#db
      .prepare(
        'INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      )
      .run(DEFAULTS_KEY, JSON.stringify(next))
  }
}
