import { z } from 'zod'
import { type AgentEntry, type AgentSessionView, remoteProjectId, type ThreadEvent } from '../../shared/api.ts'
import { type Database, transaction } from '../db.ts'
import { threadTitle } from '../threads/store.ts'
import type { AgentRuntime } from './agent-tasks.ts'
import { nonce } from './peer-handshake.ts'
import { unverifiedTask } from './project-access.ts'
import { delegatedTurn, type HistoryGrant, type Intent } from './task-protocol.ts'
import { digestOf } from './writes.ts'

const References = z.array(z.object({ seq: z.number().int().positive(), image: z.boolean() })).max(200)
interface Snapshot {
  task: string
  summary: AgentSessionView
  entries?: z.infer<typeof References>
}

interface Pending {
  binding: string
  items: Snapshot[]
  order: number
  grant: HistoryGrant
  operator: AbortSignal
  project?: AbortSignal
}

export class AgentHistory {
  readonly #db: Database
  readonly #runtime: AgentRuntime
  readonly #pending = new Map<string, Pending>()
  readonly #accepted = new Map<string, { summary: number; body: number }>()
  #order = 0
  readonly #latestInput

  constructor(db: Database, runtime: AgentRuntime) {
    this.#db = db
    this.#latestInput = db.prepare(`SELECT seq, item_id, data ->> '$.turnId' AS turn
      FROM events WHERE thread_id=? AND kind='item'
      AND (item_id GLOB 'question:turn_delegated_*' OR item_id GLOB 'user:turn_delegated_*')
      ORDER BY seq DESC LIMIT 1`)
    this.#runtime = runtime
    db.exec('DELETE FROM remote_agent_receipts')
  }

  question(session: string) {
    const row = this.#latestInput.get(session)
    if (!row || row.item_id !== `question:${row.turn}`) return
    return { task: String(row.turn).slice(delegatedTurn('').length), seq: Number(row.seq) }
  }

  signedQuestion(session: string, seq: number) {
    const row = this.#db
      .prepare(`SELECT data ->> '$.body.text' AS text FROM remote_agent_history, json_each(entries) AS item
      JOIN events ON events.seq=item.value ->> '$.seq' AND thread_id=session
      WHERE session=? AND events.seq=? AND data ->> '$.body.type'='notice'`)
      .get(session, seq)
    return typeof row?.text === 'string' ? row.text : undefined
  }

  #userMessage(session: string, task: string, first = false) {
    return this.#db
      .prepare(
        `SELECT seq,created_at FROM events JOIN threads ON threads.id=events.thread_id
        WHERE thread_id=? AND kind='item' AND item_id=? AND data ->> '$.body.type'='user'
        AND data ->> '$.turnId'=? ORDER BY seq ${first ? 'ASC' : 'DESC'} LIMIT 1`,
      )
      .get(session, `user:${delegatedTurn(task)}`, delegatedTurn(task))
  }

  submitted(intent: Intent, text: string, first: boolean) {
    const event = this.#userMessage(intent.session, intent.id, first)
    if (!event) throw unverifiedTask()
    if (!first) return
    this.#db
      .prepare(
        'INSERT OR IGNORE INTO remote_agent_history (session,task_id,title,updated_at,entries) VALUES (?,?,?,?,?)',
      )
      .run(
        intent.session,
        intent.id,
        threadTitle(text),
        event.created_at,
        JSON.stringify([{ seq: event.seq, image: false }]),
      )
  }

  take(binding: string, receipt: string, operator: AbortSignal) {
    const pending = this.#pending.get(receipt)
    if (!pending || pending.binding !== binding || pending.operator !== operator) throw unverifiedTask()
    this.#pending.delete(receipt)
    return pending
  }

  prepare({ binding, items, grant, order }: Pending, receipt: string, attempt: string, ticket: string) {
    const digest = digestOf(['history-v1', receipt, attempt, ticket, binding, grant, order, items])
    this.#db.prepare('INSERT INTO remote_agent_receipts(digest,task_id) VALUES(?,?)').run(digest, items[0].task)
    return digest
  }

  discard(digest: string) {
    this.#db.prepare('DELETE FROM remote_agent_receipts WHERE digest=?').run(digest)
  }

  confirm({ items, order, binding }: Pending, projectId: string, digest: string) {
    let superseded = false
    const save = this.#db.prepare(`INSERT INTO remote_agent_history (session,task_id,title,updated_at,entries)
      VALUES (?,?,?,?,COALESCE(?, '[]')) ON CONFLICT(session) DO UPDATE SET
      task_id=excluded.task_id,title=excluded.title,updated_at=excluded.updated_at,
      entries=COALESCE(?,remote_agent_history.entries)`)
    const body = this.#db.prepare('UPDATE remote_agent_history SET entries=? WHERE session=?')
    const changes = transaction(this.#db, () => {
      const prepared = this.#db
        .prepare('DELETE FROM remote_agent_receipts WHERE digest=? AND task_id=?')
        .run(digest, items[0].task)
      if (!prepared.changes) throw unverifiedTask()
      const next = new Map<string, { summary: number; body: number }>()
      for (const { task, summary, entries } of items) {
        const id = summary.id
        if (!this.#runtime.conversations.store.get(id)) continue
        const previous = this.#accepted.get(id) ?? { summary: 0, body: 0 }
        if (order < previous.summary) superseded = true
        const refs = entries && order > previous.body ? JSON.stringify(entries) : null
        if (order > previous.summary) save.run(id, task, summary.title, summary.updatedAt, refs, refs)
        else if (refs) body.run(refs, id)
        next.set(id, { summary: Math.max(order, previous.summary), body: refs ? order : previous.body })
      }
      return next
    })
    for (const [id, version] of changes) this.#accepted.set(id, version)
    if (!superseded) return true
    const session = items.find((item) => item.entries)?.summary.id
    return { confirmed: this.#confirmed(binding, projectId, session) }
  }

  #confirmed(binding: string, projectId: string, session?: string) {
    const { store } = this.#runtime.conversations
    const rows = this.#db
      .prepare(`SELECT h.session,h.title,h.updated_at,CASE WHEN h.session=? THEN h.entries END AS entries,
        t.host,threads.project_id FROM remote_agent_history h JOIN threads ON threads.id=h.session
      JOIN remote_agent_tasks t ON t.id=h.task_id AND t.session=h.session
      WHERE t.binding=? ORDER BY h.updated_at DESC`)
      .all(session ?? null, binding)
    const sessions: AgentSessionView[] = []
    let entries: AgentEntry[] = []
    for (const row of rows) {
      const id = String(row.session)
      if (row.project_id !== remoteProjectId(id, projectId)) continue
      sessions.push({
        id,
        title: String(row.title),
        updatedAt: Number(row.updated_at),
        state: 'idle',
        lineage: String(row.host),
      })
      if (id !== session) continue
      const prior = References.parse(JSON.parse(String(row.entries)))
      entries = this.#entries(
        store.acknowledgedEvents(
          id,
          prior.map((item) => item.seq),
        ),
        new Set(prior.filter((item) => item.image).map((item) => item.seq)),
      )
    }
    return { sessions, entries }
  }

  capture(
    binding: string,
    projectId: string,
    session: string | undefined,
    task: string | undefined,
    outcomes: boolean,
    questions: boolean,
    state: (id: string) => AgentSessionView['state'],
  ) {
    const order = ++this.#order
    const { conversations } = this.#runtime
    const rows = this.#db
      .prepare(`SELECT t.id,t.session,t.host,threads.project_id,threads.title,threads.updated_at
      FROM remote_agent_tasks t JOIN threads ON threads.id=t.session
      WHERE t.rowid IN (SELECT MAX(rowid) FROM remote_agent_tasks WHERE binding=? GROUP BY session) ORDER BY t.rowid DESC`)
      .all(binding)
    const candidates: Snapshot[] = []
    for (const row of rows) {
      const id = String(row.session)
      if (row.project_id !== remoteProjectId(id, projectId)) continue
      const task = String(row.id)
      const summary: AgentSessionView = {
        id,
        title: String(row.title),
        updatedAt: Number(row.updated_at),
        state: state(id),
        lineage: String(row.host),
      }
      const question = this.question(id)
      if (question) {
        if (questions && id === session) summary.question = { ...question, ready: summary.state === 'idle' }
        summary.state = 'waiting'
      } else if (outcomes && summary.state === 'idle') {
        const last = conversations.store.lastOutcome(id)
        if (last?.turnId === delegatedTurn(task)) {
          const type = last.data.type
          if (type === 'completed' || type === 'failed') summary.outcome = type
          if (type === 'interrupted') summary.outcome = 'stopped'
        }
      }
      candidates.push({ task, summary })
    }
    const selected = candidates.find((item) => item.summary.id === session)
    const accepted =
      selected &&
      task &&
      this.#db
        .prepare('SELECT 1 FROM remote_agent_tasks WHERE id=? AND session=? AND binding=? AND host=?')
        .get(task, selected.summary.id, binding, selected.summary.lineage) &&
      this.#userMessage(selected.summary.id, task)
        ? task
        : undefined
    const latest = selected ? conversations.store.delegatedBacklog(selected.summary.id, projectId) : []
    const question = selected?.summary.question
    if (question && session && !latest.some((event) => event.seq === question.seq)) {
      const [record] = conversations.store.acknowledgedEvents(session, [question.seq])
      if (!record) throw unverifiedTask()
      if (latest.length >= 200) latest.shift()
      latest.unshift(record)
    }
    const current = candidates[0]
    const present = (operator: AbortSignal, grant: HistoryGrant | null, project?: AbortSignal) => {
      const confirmed = this.#confirmed(binding, projectId, session)
      const { entries } = confirmed
      if (!grant || current?.summary.lineage !== grant.lineage) return { confirmed, pending: null }
      const items = candidates.filter((item) => item.summary.lineage === grant.lineage)
      const receipt = nonce()
      const body =
        selected && selected.summary.lineage === grant.lineage ? this.#entries(latest, undefined, entries) : null
      if (body && selected) selected.entries = body.map((item) => ({ seq: item.seq, image: !!item.image }))
      for (const key of this.#pending.keys()) {
        if (this.#pending.size < 128) break
        this.#pending.delete(key)
      }
      this.#pending.set(receipt, { binding, items, order, grant, operator, project })
      return {
        confirmed,
        pending: {
          receipt,
          ...(body && accepted ? { accepted } : {}),
          grant,
          sessions: items.map((item) => item.summary),
          entries: body?.map((item) => (entries.includes(item) ? item.seq : item)) ?? null,
        },
      }
    }
    return { task: current?.task, present }
  }

  #entries(events: ThreadEvent[], images?: Set<number>, confirmed: AgentEntry[] = []) {
    const { media } = this.#runtime
    const entries: AgentEntry[] = []
    let remaining = 2_000_000
    const known = new Map(confirmed.map((item) => [item.seq, item]))
    for (const event of events) {
      const prior = known.get(event.seq)
      if (prior && (prior.kind !== 'tool' || prior.image)) {
        const size = prior.image ? Buffer.byteLength(prior.image.slice(prior.image.indexOf(',') + 1), 'base64') : 0
        if (size <= remaining) {
          entries.push(prior)
          remaining -= size
          continue
        }
      }
      if (event.kind === 'item') {
        const item = event.data
        if (item.type === 'user' || item.type === 'assistant' || item.type === 'notice')
          entries.push({ seq: event.seq, kind: item.type, text: item.text.slice(0, 64000) })
        if (item.type === 'tool') {
          const entry: AgentEntry = {
            seq: event.seq,
            kind: 'tool',
            text: [item.title ?? item.name, item.output.slice(-8000)].join('\n'),
          }
          const image = item.images?.[0]
          const file = image && (!images || images.has(event.seq)) && remaining > 0 ? media.read(image.hash) : undefined
          if (file && file.bytes.length <= remaining && /^image\/(png|jpeg|webp)$/.test(file.mimeType)) {
            entry.image = `data:${file.mimeType};base64,${file.bytes.toString('base64')}`
            remaining -= file.bytes.length
          }
          entries.push(entry)
        }
      } else if (event.kind === 'turn') {
        const turn = event.data
        if (turn.type === 'interrupted' && turn.reason)
          entries.push({ seq: event.seq, kind: 'notice', text: turn.reason })
        if (turn.type === 'failed') entries.push({ seq: event.seq, kind: 'notice', text: turn.error })
        if (turn.type === 'changes')
          entries.push({
            seq: event.seq,
            kind: 'changes',
            text: [
              ...turn.files.map((file) => file.path),
              ...(turn.plugins ?? []).flatMap((item) => item.summary ?? item.items),
            ].join('\n'),
          })
      }
    }
    return entries
  }
}
