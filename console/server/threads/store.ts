import { randomUUID } from 'node:crypto'
import { copyOf, type Language, parseLanguage } from '@dfs/contracts'
import {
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

function toSubtask(row: SubtaskRow): SubtaskRecord {
  return {
    id: row.id,
    threadId: row.thread_id,
    isolation: SUBTASK_ISOLATIONS.includes(row.isolation as SubtaskIsolation)
      ? (row.isolation as SubtaskIsolation)
      : 'shared',
    status: SUBTASK_STATUSES.includes(row.status as SubtaskStatus) ? (row.status as SubtaskStatus) : 'interrupted',
    result: row.result,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
    deliveredAt: row.delivered_at,
    handOff: row.hand_off,
  }
}

export interface StoredItem {
  seq: number
  itemId: string
  turnId: string
  at: number
  item: ThreadItem
}

interface ThreadRow {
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

const ENDED_TURNS = "('completed', 'failed', 'interrupted')"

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

export class ThreadStore {
  readonly #db: Database
  readonly #remote: RemoteStore
  readonly #lastTurns = new Map<string, LastTurn | null>()

  constructor(db: Database, remote = new RemoteStore(db)) {
    this.#db = db
    this.#remote = remote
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
    const row = this.#db.prepare(`SELECT ${THREAD_COLUMNS} FROM threads WHERE id = ?`).get(id) as ThreadRow | undefined
    return row ? toThread(row) : undefined
  }

  list(projectId: string) {
    const rows = this.#db
      .prepare(`SELECT ${THREAD_COLUMNS} FROM threads WHERE project_id = ? ORDER BY updated_at DESC, created_at DESC`)
      .all(projectId) as unknown as ThreadRow[]
    return rows.map(toThread)
  }

  all() {
    const rows = this.#db.prepare(`SELECT ${THREAD_COLUMNS} FROM threads`).all() as unknown as ThreadRow[]
    return rows.map(toThread)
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
    const row = this.#db
      .prepare(
        `SELECT seq, thread_id, kind, item_id, data, at FROM events WHERE thread_id = ? AND seq <= ? AND kind = 'turn' AND json_extract(data, '$.body.type') IN ${ENDED_TURNS} ORDER BY seq DESC LIMIT 1`,
      )
      .get(threadId, through ?? Number.MAX_SAFE_INTEGER) as EventRow | undefined
    const last = row ? lastTurnOf(toEvent(row)) : null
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
      .prepare(`SELECT ${THREAD_COLUMNS} FROM threads WHERE json_extract(worktree, '$.owner') = ?`)
      .all(owner) as unknown as ThreadRow[]
    return rows.map(toThread)
  }

  children(parentId: string) {
    const rows = this.#db
      .prepare(`SELECT ${THREAD_COLUMNS} FROM threads WHERE parent_id = ? ORDER BY created_at`)
      .all(parentId) as unknown as ThreadRow[]
    return rows.map(toThread)
  }

  delete(id: string) {
    return transaction(this.#db, () => {
      const orphans = this.children(id).map((child) => child.id)
      for (const child of orphans) this.#db.prepare('DELETE FROM subtasks WHERE thread_id = ?').run(child)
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
    const row = this.#db.prepare(`SELECT ${SUBTASK_COLUMNS} FROM subtasks WHERE thread_id = ?`).get(threadId) as
      | SubtaskRow
      | undefined
    return row ? toSubtask(row) : undefined
  }

  allSubtasks() {
    const rows = this.#db.prepare(`SELECT ${SUBTASK_COLUMNS} FROM subtasks`).all() as unknown as SubtaskRow[]
    return rows.map(toSubtask)
  }

  updateSubtask(
    id: string,
    patch: Partial<Pick<SubtaskRecord, 'status' | 'result' | 'finishedAt' | 'deliveredAt'>>,
  ): SubtaskRecord | undefined {
    const current = this.subtask(id)
    if (!current) return undefined
    const next = { ...current, ...patch }
    this.#db
      .prepare('UPDATE subtasks SET status = ?, result = ?, finished_at = ?, delivered_at = ? WHERE id = ?')
      .run(next.status, next.result, next.finishedAt, next.deliveredAt, id)
    return next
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

  turnOutcomes(threadId: string) {
    const rows = this.#db
      .prepare(
        "SELECT seq, thread_id, kind, item_id, data, at FROM events WHERE thread_id = ? AND kind = 'turn' AND json_extract(data, '$.body.type') IN ('completed', 'failed', 'interrupted') ORDER BY seq",
      )
      .all(threadId) as unknown as EventRow[]
    return rows.map(toEvent).flatMap((event) => (event.kind === 'turn' ? [event] : []))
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

  append(threadId: string, event: NewEvent, now = Date.now()): ThreadEvent {
    this.#remote.expireThread(threadId)
    const data = JSON.stringify({ turnId: event.turnId, body: event.data })
    const result = this.#db
      .prepare('INSERT INTO events (thread_id, kind, item_id, data, at) VALUES (?, ?, ?, ?, ?)')
      .run(threadId, event.kind, event.itemId, data, now)
    const appended = { ...event, seq: Number(result.lastInsertRowid), threadId, at: now } as ThreadEvent
    const ended = lastTurnOf(appended)
    if (ended) this.#lastTurns.set(threadId, ended)
    return appended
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
    return this.#backlog(session, 0, Number.MAX_SAFE_INTEGER)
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
