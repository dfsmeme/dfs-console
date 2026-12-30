import { copyOf, type TopicBrief, TopicMaterial, TopicOutline } from '@dfs/contracts'
import { transaction } from '@dfs/plugin-server/database'
import {
  type Author,
  BRIEF_LIMIT,
  type Job,
  MATERIAL_TEXT_LIMIT,
  type MaterialKind,
  type MaterialOrigin,
  type MaterialState,
  type MaterialView,
  NOTE_LIMIT,
  OUTLINES_PER_BATCH,
  type OutlineView,
  type Refusal,
  type TestRecord,
  TITLE_LIMIT,
  type TopicKind,
  type TopicLead,
  type TopicSummary,
  type TopicView,
} from '../shared/api.ts'
import { sameOutline, samePart } from '../shared/outlines.ts'
import { topicsCopy } from './copy/topics.ts'
import type { Database } from './db.ts'
import { newId } from './ids.ts'
import type { Leads } from './leads.ts'
import { materialText } from './material-text.ts'

export class RefusedError extends Error {
  readonly reason: Refusal
  constructor(reason: Refusal, message: string) {
    super(message)
    this.reason = reason
  }
}

interface TopicRow {
  project_id: string
  revision: number
  title: string
  brief: string
  kind: TopicKind
  lead: string | null
  selected: string | null
  updated_at: number
}

interface OutlineRow {
  id: string
  number: number
  batch: number
  base: string | null
  direction: string
  author: Author
  doc: string
  at: number
}

interface MaterialRow {
  id: string
  direction: string
  revision: number
  origin: MaterialOrigin
  state: MaterialState
  kind: MaterialKind
  text: string
  given: string | null
  source: string | null
  scope: string | null
  url: string | null
  asset_id: string | null
  note: string | null
  test: string | null
  author: Author
  updated_at: number
}

export interface MaterialInput {
  origin: MaterialOrigin
  state: MaterialState
  kind: MaterialKind
  text: string
  given?: string | null
  source?: string | null
  scope?: string | null
  url?: string | null
  assetId?: string | null
  note?: string | null
  test?: TestRecord | null
  by: Author
}

export interface MaterialChange {
  text?: string
  scope?: string | null
  note?: string | null
  state?: MaterialState
  kind?: MaterialKind
  url?: string | null
  assetId?: string | null
}

export class Topics {
  readonly #db: Database
  readonly #leads: Leads
  readonly #now: () => number
  readonly #listeners = new Set<() => void>()
  revision = 1

  constructor(db: Database, leads: Leads, now: () => number = Date.now) {
    this.#db = db
    this.#leads = leads
    this.#now = now
  }

  onChange(listener: () => void) {
    this.#listeners.add(listener)
  }

  #changed() {
    this.revision += 1
    for (const listener of this.#listeners) listener()
  }

  #row(projectId: string) {
    return this.#db.prepare('SELECT * FROM topics WHERE project_id = ?').get(projectId) as unknown as
      | TopicRow
      | undefined
  }

  #outlineRows(projectId: string) {
    return this.#db
      .prepare('SELECT * FROM outlines WHERE project_id = ? ORDER BY number')
      .all(projectId) as unknown as OutlineRow[]
  }

  #outline(projectId: string, id: string) {
    return this.#db.prepare('SELECT * FROM outlines WHERE project_id = ? AND id = ?').get(projectId, id) as unknown as
      | OutlineRow
      | undefined
  }

  #materialRows(projectId: string, direction: string) {
    return this.#db
      .prepare('SELECT * FROM materials WHERE project_id = ? AND direction = ? ORDER BY created_at, rowid')
      .all(projectId, direction) as unknown as MaterialRow[]
  }

  has(projectId: string) {
    return this.#row(projectId) !== undefined
  }

  list(): Omit<TopicSummary, 'projectName'>[] {
    const rows = this.#db.prepare('SELECT * FROM topics ORDER BY updated_at DESC').all() as unknown as TopicRow[]
    const count = this.#db.prepare('SELECT count(*) AS n FROM outlines WHERE project_id = ?')
    return rows.map((row) => ({
      projectId: row.project_id,
      title: row.title,
      outlines: (count.get(row.project_id) as { n: number }).n,
      selected: row.selected !== null,
      materials: this.brief(row.project_id)?.materials.length ?? 0,
      updatedAt: row.updated_at,
    }))
  }

  view(projectId: string): Omit<TopicView, 'projectName'> | null {
    const row = this.#row(projectId)
    if (!row) return null
    const outlines = this.#outlineRows(projectId)
    const numbers = new Map(outlines.map((outline) => [outline.id, outline.number]))
    const direction = outlines.find((outline) => outline.id === row.selected)?.direction ?? null
    const total = this.#db.prepare('SELECT count(*) AS n FROM materials WHERE project_id = ?').get(projectId) as {
      n: number
    }
    const materials = direction ? this.#materialRows(projectId, direction) : []
    return {
      projectId,
      revision: row.revision,
      title: row.title,
      brief: row.brief,
      kind: row.kind,
      lead: row.lead ? (JSON.parse(row.lead) as TopicLead) : null,
      selected: row.selected,
      outlines: outlines.map(
        (outline): OutlineView => ({
          id: outline.id,
          number: outline.number,
          batch: outline.batch,
          baseNumber: outline.base ? (numbers.get(outline.base) ?? null) : null,
          by: outline.author,
          at: outline.at,
          outline: TopicOutline.parse(JSON.parse(outline.doc)),
        }),
      ),
      materials: materials.map(materialView),
      otherMaterials: total.n - materials.length,
    }
  }

  brief(projectId: string): TopicBrief | null {
    const topic = this.view(projectId)
    const selected = topic?.outlines.find((outline) => outline.id === topic.selected)
    if (!topic || !selected) return null
    return {
      projectId: projectId as TopicBrief['projectId'],
      title: topic.title,
      brief: topic.brief,
      outline: { ...selected.outline, id: selected.id },
      materials: topic.materials.flatMap((material) => {
        if (material.state !== 'used') return []
        const parsed = TopicMaterial.safeParse({
          kind: material.kind,
          text: materialText(material),
          ...(material.url ? { url: material.url } : {}),
          ...(material.assetId ? { assetId: material.assetId } : {}),
        })
        return parsed.success ? [parsed.data] : []
      }),
    }
  }

  confirmLead(leadId: string, projectId: string): { projectId: string; already: boolean } {
    const copy = copyOf(topicsCopy)
    const result = transaction(this.#db, () => {
      const lead = this.#leads.get(leadId)
      if (!lead) throw new RefusedError('missing', copy.leadMissing)
      if (lead.state === 'confirmed' && lead.projectId) return { projectId: lead.projectId, already: true }
      if (this.has(projectId)) throw new RefusedError('taken', copy.projectTaken)
      this.#insert(projectId, lead.title, '', this.#leads.snapshot(lead))
      this.#leads.confirm(leadId, projectId)
      return { projectId, already: false }
    })
    if (!result.already) {
      this.#leads.changed()
      this.#changed()
    }
    return result
  }

  create(projectId: string, title: string, brief: string) {
    const copy = copyOf(topicsCopy)
    const cleanTitle = this.#title(title)
    const cleanBrief = this.#briefText(brief)
    if (!cleanBrief) throw new RefusedError('invalid', copy.briefNeeded)
    transaction(this.#db, () => {
      if (this.has(projectId)) throw new RefusedError('taken', copy.projectTaken)
      this.#insert(projectId, cleanTitle, cleanBrief, null)
    })
    this.#changed()
  }

  #insert(projectId: string, title: string, brief: string, lead: TopicLead | null) {
    const at = this.#now()
    this.#db
      .prepare(
        "INSERT INTO topics (project_id, revision, title, brief, kind, lead, created_at, updated_at) VALUES (?, 1, ?, ?, 'other', ?, ?, ?)",
      )
      .run(
        projectId,
        Array.from(title).slice(0, TITLE_LIMIT).join(''),
        brief,
        lead ? JSON.stringify(lead) : null,
        at,
        at,
      )
  }

  #title(value: string) {
    const title = value.trim()
    if (!title || title.length > TITLE_LIMIT)
      throw new RefusedError('invalid', copyOf(topicsCopy).badTitle(TITLE_LIMIT))
    return title
  }

  #briefText(value: string) {
    const brief = value.trim()
    if (brief.length > BRIEF_LIMIT) throw new RefusedError('invalid', copyOf(topicsCopy).briefLong(BRIEF_LIMIT))
    return brief
  }

  #write(projectId: string, expected: number | null, change: (row: TopicRow) => Partial<TopicRow> | null) {
    const copy = copyOf(topicsCopy)
    const wrote = transaction(this.#db, () => {
      const row = this.#row(projectId)
      if (!row) throw new RefusedError('missing', copy.topicMissing)
      if (expected !== null && row.revision !== expected) throw new RefusedError('stale', copy.stale)
      const next = change(row)
      if (!next) return false
      const merged = { ...row, ...next }
      this.#db
        .prepare(
          'UPDATE topics SET revision = ?, title = ?, brief = ?, kind = ?, selected = ?, updated_at = ? WHERE project_id = ?',
        )
        .run(row.revision + 1, merged.title, merged.brief, merged.kind, merged.selected, this.#now(), projectId)
      return true
    })
    if (wrote) this.#changed()
    return wrote
  }

  update(projectId: string, expected: number, change: { title?: string; brief?: string; kind?: TopicKind }) {
    const next = {
      ...(change.title === undefined ? {} : { title: this.#title(change.title) }),
      ...(change.brief === undefined ? {} : { brief: this.#briefText(change.brief) }),
      ...(change.kind === undefined ? {} : { kind: change.kind }),
    }
    this.#write(projectId, expected, (row) => {
      if (next.brief === '' && !row.lead) throw new RefusedError('invalid', copyOf(topicsCopy).briefNeeded)
      return next
    })
  }

  #addOutline(projectId: string, outline: TopicOutline, rest: Omit<OutlineRow, 'id' | 'number' | 'doc' | 'at'>) {
    const last = this.#db.prepare('SELECT max(number) AS n FROM outlines WHERE project_id = ?').get(projectId) as {
      n: number | null
    }
    const id = newId('otl')
    this.#db
      .prepare(
        'INSERT INTO outlines (id, project_id, number, batch, base, direction, author, doc, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        id,
        projectId,
        (last.n ?? 0) + 1,
        rest.batch,
        rest.base,
        rest.direction || id,
        rest.author,
        JSON.stringify({ ...outline, id }),
        this.#now(),
      )
    return id
  }

  submitOutlines(projectId: string, expected: number, given: readonly unknown[], kind: TopicKind) {
    const copy = copyOf(topicsCopy)
    if (given.length !== OUTLINES_PER_BATCH) throw new RefusedError('invalid', copy.threeOutlines(OUTLINES_PER_BATCH))
    const outlines = given.map((value, at) => {
      const parsed = TopicOutline.safeParse({ ...(value as object), id: 'new' })
      if (parsed.success) return parsed.data
      const issue = parsed.error.issues[0]
      throw new RefusedError('invalid', copy.badOutline(at + 1, issue?.path.join('.') ?? '', issue?.message ?? ''))
    })
    for (const [at, outline] of outlines.entries())
      for (const [other, before] of outlines.slice(0, at).entries()) {
        const part = samePart(before, outline)
        if (part) throw new RefusedError('invalid', copy.alike(other + 1, at + 1, copy.parts[part]))
      }
    const ids: string[] = []
    this.#write(projectId, expected, () => {
      const known = this.#outlineRows(projectId)
      const repeated = outlines.findIndex((outline) =>
        known.some((row) => sameOutline(JSON.parse(row.doc) as TopicOutline, outline)),
      )
      if (repeated >= 0) throw new RefusedError('invalid', copy.repeated(repeated + 1))
      const batch = Math.max(0, ...known.map((row) => row.batch)) + 1
      for (const outline of outlines)
        ids.push(this.#addOutline(projectId, outline, { batch, base: null, direction: '', author: 'assistant' }))
      return { kind }
    })
    return ids
  }

  reviseOutline(projectId: string, expected: number, baseId: string, value: unknown, by: Author, select = false) {
    const copy = copyOf(topicsCopy)
    const parsed = TopicOutline.safeParse({ ...(value as object), id: 'new' })
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      throw new RefusedError('invalid', copy.badEdit(issue?.path.join('.') ?? '', issue?.message ?? ''))
    }
    let id = ''
    this.#write(projectId, expected, () => {
      const base = this.#outline(projectId, baseId)
      if (!base) throw new RefusedError('missing', copy.outlineMissing)
      if (sameOutline(JSON.parse(base.doc) as TopicOutline, parsed.data))
        throw new RefusedError('invalid', copy.unchanged)
      id = this.#addOutline(projectId, parsed.data, {
        batch: base.batch,
        base: base.id,
        direction: base.direction,
        author: by,
      })
      return select ? { selected: id } : {}
    })
    return id
  }

  select(projectId: string, expected: number, outlineId: string) {
    this.#write(projectId, expected, (row) => {
      if (!this.#outline(projectId, outlineId)) throw new RefusedError('missing', copyOf(topicsCopy).outlineMissing)
      return row.selected === outlineId ? null : { selected: outlineId }
    })
  }

  #direction(projectId: string, row: TopicRow, outlineId: string | null) {
    const copy = copyOf(topicsCopy)
    if (!row.selected) throw new RefusedError('unselected', copy.unselected)
    const selected = this.#outline(projectId, row.selected)
    if (!selected) throw new RefusedError('unselected', copy.unselected)
    if (outlineId !== null && this.#outline(projectId, outlineId)?.direction !== selected.direction)
      throw new RefusedError('stale', copy.otherDirection)
    return selected.direction
  }

  requireSelected(projectId: string, outlineId: string | null = null) {
    const row = this.#row(projectId)
    if (!row) throw new RefusedError('missing', copyOf(topicsCopy).topicMissing)
    this.#direction(projectId, row, outlineId)
  }

  addMaterials(projectId: string, outlineId: string | null, inputs: readonly MaterialInput[]) {
    for (const input of inputs) checkMaterial(input)
    const ids: string[] = []
    this.#write(projectId, null, (row) => {
      const direction = this.#direction(projectId, row, outlineId)
      const add = this.#db.prepare(
        `INSERT INTO materials (id, project_id, direction, revision, origin, state, kind, text, given, source, scope, url, asset_id, note, test, author, created_at, updated_at)
         VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      for (const input of inputs) {
        const id = newId('mat')
        const at = this.#now()
        add.run(
          id,
          projectId,
          direction,
          input.origin,
          input.state,
          input.kind,
          input.text.trim(),
          input.given ?? null,
          input.source?.trim() || null,
          input.scope?.trim() || null,
          input.url ?? null,
          input.assetId ?? null,
          input.note?.trim() || null,
          input.test ? JSON.stringify(input.test) : null,
          input.by,
          at,
          at,
        )
        ids.push(id)
      }
      return {}
    })
    return ids
  }

  #material(projectId: string, id: string) {
    const row = this.#db.prepare('SELECT * FROM materials WHERE project_id = ? AND id = ?').get(projectId, id) as
      | unknown
      | undefined
    return (row as MaterialRow | undefined) ?? null
  }

  material(projectId: string, id: string) {
    const row = this.#material(projectId, id)
    return row ? materialView(row) : null
  }

  changeMaterial(projectId: string, id: string, expected: number, change: MaterialChange, by: Author) {
    const copy = copyOf(topicsCopy)
    this.#write(projectId, null, (topic) => {
      const row = this.#material(projectId, id)
      if (!row) throw new RefusedError('missing', copy.materialMissing)
      if (row.revision !== expected) throw new RefusedError('stale', copy.stale)
      if (this.#direction(projectId, topic, null) !== row.direction)
        throw new RefusedError('stale', copy.otherDirection)
      const next: MaterialInput = { ...materialView(row), ...change, by }
      checkMaterial(next)
      this.#db
        .prepare(
          'UPDATE materials SET revision = revision + 1, state = ?, kind = ?, text = ?, scope = ?, url = ?, asset_id = ?, note = ?, author = ?, updated_at = ? WHERE id = ?',
        )
        .run(
          next.state,
          next.kind,
          next.text.trim(),
          next.scope?.trim() || null,
          next.url ?? null,
          next.assetId ?? null,
          next.note?.trim() || null,
          by,
          this.#now(),
          id,
        )
      return {}
    })
  }

  setJob(projectId: string, job: Omit<Job, 'at'>) {
    if (!this.has(projectId)) throw new RefusedError('missing', copyOf(topicsCopy).topicMissing)
    this.#db
      .prepare(
        `INSERT INTO jobs (project_id, kind, thread_id, title, link, at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (project_id, kind) DO UPDATE SET thread_id = excluded.thread_id, title = excluded.title,
         link = excluded.link, at = excluded.at`,
      )
      .run(projectId, job.kind, job.threadId, job.title, job.link, this.#now())
    this.#changed()
  }

  jobs(projectId: string): Job[] {
    const rows = this.#db
      .prepare('SELECT kind, thread_id AS threadId, title, link, at FROM jobs WHERE project_id = ?')
      .all(projectId) as unknown as Job[]
    return rows.map((row) => ({ ...row }))
  }

  removeProject(projectId: string) {
    transaction(this.#db, () => {
      for (const table of ['topics', 'outlines', 'materials', 'jobs'])
        this.#db.prepare(`DELETE FROM ${table} WHERE project_id = ?`).run(projectId)
      this.#db.prepare("UPDATE leads SET state = 'new', project_id = NULL WHERE project_id = ?").run(projectId)
    })
    this.#leads.changed()
    this.#changed()
  }

  counts(projectId: string) {
    const count = (table: string) =>
      (this.#db.prepare(`SELECT count(*) AS n FROM ${table} WHERE project_id = ?`).get(projectId) as { n: number }).n
    return { outlines: count('outlines'), materials: count('materials') }
  }
}

function checkMaterial(input: MaterialInput) {
  const copy = copyOf(topicsCopy)
  const text = input.text.trim()
  if (input.state === 'used' && !text) throw new RefusedError('invalid', copy.materialEmpty)
  if (text.length > MATERIAL_TEXT_LIMIT) throw new RefusedError('invalid', copy.materialLong(MATERIAL_TEXT_LIMIT))
  if ((input.note?.length ?? 0) > NOTE_LIMIT || (input.scope?.length ?? 0) > NOTE_LIMIT)
    throw new RefusedError('invalid', copy.noteLong(NOTE_LIMIT))
  if (input.state === 'dropped' && !input.note?.trim()) throw new RefusedError('invalid', copy.dropReason)
  const media = input.kind === 'image' || input.kind === 'video' || input.kind === 'recording'
  if (media && !input.assetId) throw new RefusedError('invalid', copy.assetNeeded)
  if (input.kind === 'link' && !input.url) throw new RefusedError('invalid', copy.linkNeeded)
  if (input.state === 'used') {
    const parsed = TopicMaterial.safeParse({
      kind: input.kind,
      text: materialText(input),
      ...(input.url ? { url: input.url } : {}),
      ...(input.assetId ? { assetId: input.assetId } : {}),
    })
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      throw new RefusedError('invalid', copy.badMaterial(issue?.path.join('.') ?? '', issue?.message ?? ''))
    }
  }
}

function materialView(row: MaterialRow): MaterialView {
  return {
    id: row.id,
    revision: row.revision,
    origin: row.origin,
    state: row.state,
    kind: row.kind,
    text: row.text,
    given: row.given,
    source: row.source,
    scope: row.scope,
    url: row.url,
    assetId: row.asset_id,
    note: row.note,
    test: row.test ? (JSON.parse(row.test) as TestRecord) : null,
    by: row.author,
    updatedAt: row.updated_at,
  }
}
