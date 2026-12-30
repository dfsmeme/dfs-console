import { transaction } from '@dfs/plugin-server/database'
import type { Lead, LeadState, LeadVerdict, RunStage, RunView, SourceView, TopicLead } from '../shared/api.ts'
import type { Database } from './db.ts'
import { type FeedEntry, linkKey, titleKey } from './feed.ts'
import { newId } from './ids.ts'
import { PRESET_SOURCES } from './presets.ts'

export const LEADS_SHOWN = 200
export const LEADS_SHOWN_DAYS = 30
const DAY_MS = 24 * 60 * 60_000
const TITLE_KEY_MIN = 10

interface LeadRow {
  id: string
  title: string
  summary: string
  url: string
  published_at: number | null
  found_at: number
  state: LeadState
  verdict: LeadVerdict
  reason: string
  angle: string
  merged_into: string | null
  project_id: string | null
}

interface SourceRow {
  id: string
  name: string
  url: string
  enabled: number
  preset: number
  checked_at: number | null
  ok_at: number | null
  error: string | null
}

interface RunRow {
  day: string
  started_at: number
  finished_at: number | null
  attempts: number
  added: number
  repeated: number
  failed_sources: number
  screen_error: string | null
}

export interface Screened {
  id: string
  recommend: boolean
  reason: string
  angle: string
  sameAs: string | null
}

export interface RunRecord {
  day: string
  startedAt: number
  finishedAt: number | null
  attempts: number
  added: number
  repeated: number
  failedSources: number
  screenError: string | null
}

export class Leads {
  readonly #db: Database
  readonly #now: () => number
  readonly #listeners = new Set<() => void>()
  revision = 1

  constructor(db: Database, now: () => number = Date.now) {
    this.#db = db
    this.#now = now
    this.#addPresets()
  }

  onChange(listener: () => void) {
    this.#listeners.add(listener)
  }

  changed() {
    this.revision += 1
    for (const listener of this.#listeners) listener()
  }

  #addPresets() {
    if (this.#db.prepare('SELECT 1 FROM sources LIMIT 1').get()) return
    const add = this.#db.prepare(
      'INSERT INTO sources (id, name, url, enabled, preset, created_at) VALUES (?, ?, ?, 0, 1, ?)',
    )
    transaction(this.#db, () => {
      for (const [at, { name, url }] of PRESET_SOURCES.entries()) add.run(newId('src'), name, url, this.#now() + at)
    })
  }

  sources(): SourceView[] {
    const rows = this.#db.prepare('SELECT * FROM sources ORDER BY created_at').all() as unknown as SourceRow[]
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      url: row.url,
      enabled: row.enabled === 1,
      preset: row.preset === 1,
      checkedAt: row.checked_at,
      okAt: row.ok_at,
      error: row.error,
    }))
  }

  addSource(name: string, url: string): SourceView | null {
    if (this.#db.prepare('SELECT 1 FROM sources WHERE url = ?').get(url)) return null
    const id = newId('src')
    this.#db
      .prepare('INSERT INTO sources (id, name, url, enabled, preset, created_at) VALUES (?, ?, ?, 1, 0, ?)')
      .run(id, name, url, this.#now())
    this.changed()
    return this.sources().find((source) => source.id === id) ?? null
  }

  enable(ids: readonly string[], enabled: boolean) {
    const set = this.#db.prepare('UPDATE sources SET enabled = ?, error = NULL WHERE id = ?')
    transaction(this.#db, () => {
      for (const id of ids) set.run(enabled ? 1 : 0, id)
    })
    this.changed()
  }

  removeSource(id: string) {
    const removed = this.#db.prepare('DELETE FROM sources WHERE id = ? AND preset = 0').run(id).changes > 0
    if (removed) this.changed()
    return removed
  }

  checked(id: string, error: string | null) {
    const at = this.#now()
    if (error === null)
      this.#db.prepare('UPDATE sources SET checked_at = ?, ok_at = ?, error = NULL WHERE id = ?').run(at, at, id)
    else this.#db.prepare('UPDATE sources SET checked_at = ?, error = ? WHERE id = ?').run(at, error, id)
  }

  #target(id: string) {
    const row = this.#db.prepare('SELECT merged_into FROM leads WHERE id = ?').get(id) as
      | { merged_into: string | null }
      | undefined
    return row?.merged_into ?? id
  }

  add(source: Pick<SourceView, 'id' | 'name'>, entries: readonly FeedEntry[]) {
    let added = 0
    let repeated = 0
    const byLink = this.#db.prepare('SELECT id FROM leads WHERE link_key = ?')
    const byTitle = this.#db.prepare('SELECT id FROM leads WHERE title_key = ? ORDER BY found_at LIMIT 1')
    const insert = this.#db.prepare(
      'INSERT INTO leads (id, link_key, title_key, title, summary, url, published_at, found_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    const seen = this.#db.prepare(
      'INSERT INTO lead_seen (lead_id, source_id, source_name, url, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
    )
    transaction(this.#db, () => {
      for (const entry of entries) {
        const link = linkKey(entry.url)
        const title = titleKey(entry.title)
        const found = (byLink.get(link) ?? (title.length >= TITLE_KEY_MIN ? byTitle.get(title) : undefined)) as
          | { id: string }
          | undefined
        const id = found ? this.#target(found.id) : newId('led')
        if (!found) {
          insert.run(id, link, title, entry.title, entry.summary, entry.url, entry.publishedAt, this.#now())
          added += 1
        }
        const sighted = seen.run(id, source.id, source.name, entry.url, this.#now()).changes
        if (found && sighted) repeated += 1
      }
    })
    return { added, repeated }
  }

  unscreened(limit: number) {
    return this.#rows("merged_into IS NULL AND state = 'new' AND verdict = 'pending'", [], limit)
  }

  unscreenedCount() {
    const row = this.#db
      .prepare("SELECT count(*) AS n FROM leads WHERE merged_into IS NULL AND state = 'new' AND verdict = 'pending'")
      .get() as { n: number }
    return row.n
  }

  recent(days: number, limit: number) {
    return this.#rows(
      "merged_into IS NULL AND (verdict = 'recommended' OR state = 'confirmed') AND found_at > ?",
      [this.#now() - days * DAY_MS],
      limit,
    )
  }

  screen(results: readonly Screened[]) {
    const judge = this.#db.prepare(
      "UPDATE leads SET verdict = ?, reason = ?, angle = ? WHERE id = ? AND verdict = 'pending' AND state = 'new'",
    )
    const merge = this.#db.prepare(
      "UPDATE leads SET merged_into = ?, verdict = 'filtered' WHERE id = ? AND state = 'new' AND merged_into IS NULL",
    )
    const follow = this.#db.prepare('UPDATE leads SET merged_into = ? WHERE merged_into = ?')
    const move = this.#db.prepare(
      'INSERT INTO lead_seen SELECT ?, source_id, source_name, url, at FROM lead_seen WHERE lead_id = ? ON CONFLICT DO NOTHING',
    )
    transaction(this.#db, () => {
      for (const result of results) {
        const target = result.sameAs ? this.#target(result.sameAs) : null
        const known = target && target !== result.id && this.#db.prepare('SELECT 1 FROM leads WHERE id = ?').get(target)
        if (target && known) {
          if (merge.run(target, result.id).changes) {
            follow.run(target, result.id)
            move.run(target, result.id)
          }
          continue
        }
        judge.run(result.recommend ? 'recommended' : 'filtered', result.reason, result.angle, result.id)
      }
    })
    this.changed()
  }

  #rows(where: string, values: (string | number)[], limit: number) {
    const rows = this.#db
      .prepare(`SELECT * FROM leads WHERE ${where} ORDER BY found_at DESC, published_at DESC LIMIT ?`)
      .all(...values, limit) as unknown as LeadRow[]
    return rows.map((row) => this.#view(row))
  }

  #view(row: LeadRow): Lead {
    const sources = this.#db
      .prepare('SELECT source_id AS id, source_name AS name, url, at FROM lead_seen WHERE lead_id = ? ORDER BY at')
      .all(row.id) as unknown as Lead['sources']
    return {
      id: row.id,
      title: row.title,
      summary: row.summary,
      url: row.url,
      publishedAt: row.published_at,
      foundAt: row.found_at,
      state: row.state,
      verdict: row.verdict,
      reason: row.reason,
      angle: row.angle,
      sources: sources.map((source) => ({ ...source })),
      projectId: row.project_id,
    }
  }

  get(id: string): Lead | null {
    const row = this.#db.prepare('SELECT * FROM leads WHERE id = ? AND merged_into IS NULL').get(id) as unknown as
      | LeadRow
      | undefined
    return row ? this.#view(row) : null
  }

  list() {
    return this.#rows(
      "merged_into IS NULL AND (found_at > ? OR state = 'confirmed')",
      [this.#now() - LEADS_SHOWN_DAYS * DAY_MS],
      LEADS_SHOWN,
    )
  }

  confirm(id: string, projectId: string) {
    this.#db.prepare("UPDATE leads SET state = 'confirmed', project_id = ? WHERE id = ?").run(projectId, id)
  }

  skip(id: string, skipped: boolean) {
    const [from, to] = skipped ? ['new', 'skipped'] : ['skipped', 'new']
    const done = this.#db.prepare('UPDATE leads SET state = ? WHERE id = ? AND state = ?').run(to, id, from).changes > 0
    if (done) this.changed()
    return done
  }

  snapshot(lead: Lead): TopicLead {
    return {
      id: lead.id,
      title: lead.title,
      summary: lead.summary,
      url: lead.url,
      reason: lead.reason,
      angle: lead.angle,
      source: lead.sources[0]?.name ?? '',
    }
  }

  run(day: string): RunRecord | null {
    const row = this.#db.prepare('SELECT * FROM runs WHERE day = ?').get(day) as unknown as RunRow | undefined
    return row ? runRecord(row) : null
  }

  lastRun(stage: RunStage | null = null): RunView | null {
    const row = this.#db.prepare('SELECT * FROM runs ORDER BY day DESC LIMIT 1').get() as unknown as RunRow | undefined
    if (!row) return null
    const { attempts: _attempts, ...run } = runRecord(row)
    return { ...run, stage }
  }

  saveRun(run: RunRecord) {
    this.#db
      .prepare(
        `INSERT INTO runs (day, started_at, finished_at, attempts, added, repeated, failed_sources, screen_error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (day) DO UPDATE SET started_at = excluded.started_at, finished_at = excluded.finished_at,
         attempts = excluded.attempts, added = excluded.added, repeated = excluded.repeated,
         failed_sources = excluded.failed_sources, screen_error = excluded.screen_error`,
      )
      .run(
        run.day,
        run.startedAt,
        run.finishedAt,
        run.attempts,
        run.added,
        run.repeated,
        run.failedSources,
        run.screenError,
      )
  }
}

function runRecord(row: RunRow): RunRecord {
  return {
    day: row.day,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    attempts: row.attempts,
    added: row.added,
    repeated: row.repeated,
    failedSources: row.failed_sources,
    screenError: row.screen_error,
  }
}
