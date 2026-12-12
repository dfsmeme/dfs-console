import { randomBytes } from 'node:crypto'
import { defaultStyleTier, type StyleTier } from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import type {
  ExampleKind,
  ProposalConflict,
  ProposalKind,
  ProposalSource,
  ProposalStatus,
  StyleProposal,
} from '../shared/api.ts'
import { isExampleKind, normalized, similar } from '../shared/proposals.ts'
import { proposalsAgentText } from './agent-text/proposals.ts'
import type { Database } from './db.ts'
import { parseSources } from './history.ts'

export interface ProposalFile {
  blob: string
  kind: ExampleKind
  size: number
  name: string
}

export interface NewProposal {
  kind: ProposalKind
  section: string
  find: string | null
  text: string
  tier: StyleTier | null
  reason: string
  conflict: ProposalConflict | null
  sources: ProposalSource[]
  example: ProposalFile | null
}

export interface ProposalOrigin {
  projectId: string | null
  projectName: string | null
  threadId: string | null
  threadTitle: string | null
  turnId: string | null
}

export interface AdoptedRecord {
  id: string
  kind: ProposalKind
  section: string
  find: string | null
  text: string
  reason: string
  conflict: ProposalConflict | null
  sources: ProposalSource[]
  projectName: string | null
  threadTitle: string | null
  createdAt: number
  decidedAt: number
  adoptedVersion: number | null
  example?: string | null
}

export interface ProposalRow {
  id: string
  style_id: string
  batch: string
  position: number
  kind: ProposalKind
  section: string
  find: string | null
  text: string
  reason: string
  conflict: string | null
  sources: string
  blob: string | null
  blob_kind: ExampleKind | null
  blob_size: number | null
  blob_name: string | null
  project_id: string | null
  project_name: string | null
  thread_id: string | null
  thread_title: string | null
  turn_id: string | null
  status: ProposalStatus
  created_at: number
  decided_at: number | null
  final_text: string | null
  edited: number
  adopted_version: number | null
  example_id: string | null
  tier: StyleTier | null
}

export interface ProposalFilter {
  styleId?: string
  batch?: string
  status?: ProposalStatus
}

export function newProposalId() {
  return `prp_${randomBytes(4).toString('hex')}`
}

export function newBatchId() {
  return `prb_${randomBytes(4).toString('hex')}`
}

function conflictOf(text: string | null): ProposalConflict | null {
  if (!text) return null
  try {
    const value = JSON.parse(text) as ProposalConflict
    return typeof value?.chapter === 'string' ? { chapter: value.chapter, says: String(value.says ?? '') } : null
  } catch {
    return null
  }
}

export function proposalOf(
  row: ProposalRow,
  styleName: string,
  sectionText: string,
  captions: ReadonlyMap<string, string>,
  brand = false,
): StyleProposal {
  const exampleKind = isExampleKind(row.kind)
  const pending = row.status === 'pending'
  const gone = row.find !== null && !(exampleKind ? captions.has(row.find) : sectionText.includes(row.find))
  return {
    id: row.id,
    styleId: row.style_id,
    styleName,
    batch: row.batch,
    kind: row.kind,
    section: row.section,
    find: row.find,
    text: row.text,
    tier: exampleKind ? null : row.tier,
    sectionTier: defaultStyleTier(row.section, brand),
    reason: row.reason,
    conflict: conflictOf(row.conflict),
    sources: parseSources(row.sources),
    example: exampleKind && row.blob_kind ? { kind: row.blob_kind, size: row.blob_size ?? 0 } : null,
    exampleId: exampleKind ? row.example_id : null,
    projectId: row.project_id,
    projectName: row.project_name,
    threadId: row.thread_id,
    threadTitle: row.thread_title,
    status: row.status,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
    finalText: row.final_text,
    edited: row.edited === 1,
    adoptedVersion: row.adopted_version,
    stale: pending && gone,
    current: !pending
      ? null
      : exampleKind
        ? row.find === null
          ? null
          : (captions.get(row.find) ?? null)
        : sectionText,
  }
}

function comparable(kind: ProposalKind, find: string | null, text: string) {
  return isExampleKind(kind) ? text : text.trim() || find || ''
}

export class ProposalStore {
  readonly #db: Database

  constructor(db: Database) {
    this.#db = db
  }

  row(id: string) {
    return this.#db.prepare('SELECT * FROM proposals WHERE id = ?').get(id) as ProposalRow | undefined
  }

  rows(filter: ProposalFilter): ProposalRow[] {
    const where: string[] = []
    const values: string[] = []
    if (filter.styleId) {
      where.push('style_id = ?')
      values.push(filter.styleId)
    }
    if (filter.batch) {
      where.push('batch = ?')
      values.push(filter.batch)
    }
    if (filter.status) {
      where.push('status = ?')
      values.push(filter.status)
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
    return this.#db
      .prepare(`SELECT * FROM proposals ${clause} ORDER BY created_at DESC, batch, position`)
      .all(...values) as unknown as ProposalRow[]
  }

  screen(styleId: string, item: NewProposal, sectionText: string): string | null {
    const others = this.#db
      .prepare('SELECT * FROM proposals WHERE style_id = ? AND section = ? AND status != ?')
      .all(styleId, item.section, 'adopted') as unknown as ProposalRow[]
    const mine = comparable(item.kind, item.find, item.text)
    for (const row of others) {
      if (isExampleKind(row.kind) !== isExampleKind(item.kind)) continue
      if (isExampleKind(item.kind) && row.find !== item.find) continue
      const sameFile = item.example && row.blob === item.example.blob && !row.text.trim() === !item.text.trim()
      const same = sameFile || similar(mine, comparable(row.kind, row.find, row.text))
      if (!same) continue
      return row.status === 'rejected'
        ? agentCopy(proposalsAgentText).declinedBefore(row.id)
        : agentCopy(proposalsAgentText).alreadyPending(row.id)
    }
    if (isExampleKind(item.kind)) return null
    if (item.find !== null && !sectionText.includes(item.find)) return agentCopy(proposalsAgentText).findMissing
    if (item.find === null && normalized(sectionText).includes(normalized(item.text)))
      return agentCopy(proposalsAgentText).alreadyThere
    return null
  }

  insert(styleId: string, batch: string, position: number, item: NewProposal, origin: ProposalOrigin, at: number) {
    const id = newProposalId()
    this.#db
      .prepare(
        'INSERT INTO proposals (id, style_id, batch, position, kind, section, find, text, reason, conflict, sources, blob, blob_kind, blob_size, blob_name, project_id, project_name, thread_id, thread_title, turn_id, status, created_at, example_id, tier) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        id,
        styleId,
        batch,
        position,
        item.kind,
        item.section,
        item.find,
        item.text,
        item.reason,
        item.conflict ? JSON.stringify(item.conflict) : null,
        JSON.stringify(item.sources),
        item.example?.blob ?? null,
        item.example?.kind ?? null,
        item.example?.size ?? null,
        item.example?.name ?? null,
        origin.projectId,
        origin.projectName,
        origin.threadId,
        origin.threadTitle,
        origin.turnId,
        'pending',
        at,
        isExampleKind(item.kind) ? item.find : null,
        isExampleKind(item.kind) ? null : item.tier,
      )
    return id
  }

  adopted(
    id: string,
    text: string,
    edited: boolean,
    version: number,
    at: number,
    exampleId: string | null = null,
    tier: StyleTier | null = null,
  ) {
    this.#db
      .prepare(
        'UPDATE proposals SET status = ?, final_text = ?, edited = ?, adopted_version = ?, decided_at = ?, example_id = COALESCE(?, example_id), tier = COALESCE(?, tier) WHERE id = ?',
      )
      .run('adopted', text, edited ? 1 : 0, version, at, exampleId, tier, id)
  }

  rejected(id: string, at: number) {
    this.#db.prepare('UPDATE proposals SET status = ?, decided_at = ? WHERE id = ?').run('rejected', at, id)
  }

  records(styleId: string): AdoptedRecord[] {
    return this.rows({ styleId, status: 'adopted' })
      .reverse()
      .map((row) => ({
        id: row.id,
        kind: row.kind,
        section: row.section,
        find: row.find,
        text: row.final_text ?? row.text,
        reason: row.reason,
        conflict: conflictOf(row.conflict),
        sources: parseSources(row.sources),
        projectName: row.project_name,
        threadTitle: row.thread_title,
        createdAt: row.created_at,
        decidedAt: row.decided_at ?? row.created_at,
        adoptedVersion: row.adopted_version,
        example: isExampleKind(row.kind) ? row.blob_name : null,
      }))
  }

  restore(styleId: string, records: readonly AdoptedRecord[], at: number) {
    const owner = this.#db.prepare('SELECT style_id FROM proposals WHERE id = ?')
    const batch = newBatchId()
    for (const [position, record] of records.entries()) {
      const found = owner.get(record.id) as { style_id: string } | undefined
      if (found?.style_id === styleId) continue
      const id = found ? newProposalId() : record.id
      this.#db
        .prepare(
          'INSERT INTO proposals (id, style_id, batch, position, kind, section, find, text, reason, conflict, sources, project_name, thread_title, status, created_at, decided_at, final_text, edited, adopted_version, blob_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)',
        )
        .run(
          id,
          styleId,
          batch,
          position,
          record.kind,
          record.section,
          record.find,
          record.text,
          record.reason,
          record.conflict ? JSON.stringify(record.conflict) : null,
          JSON.stringify(record.sources),
          record.projectName,
          record.threadTitle,
          'adopted',
          record.createdAt || at,
          record.decidedAt || at,
          record.text,
          record.adoptedVersion,
          record.example ?? null,
        )
    }
  }
}
