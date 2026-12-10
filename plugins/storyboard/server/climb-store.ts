import type { DraftPanel } from '../shared/climb.ts'
import { DECISIONS, type Decision } from '../shared/climb.ts'
import type { ClimbBase, Mapping } from './climb-plan.ts'
import type { Database } from './db.ts'

export interface StoredDecision {
  round: number
  item: string
  decision: Decision
  mapping: Mapping
  at: number
}

function parsed<T>(text: string, fallback: T): T {
  try {
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}

export class ClimbStore {
  readonly #db: Database
  readonly #projectId: string

  constructor(db: Database, projectId: string) {
    this.#db = db
    this.#projectId = projectId
  }

  base(climbId: string): ClimbBase | null {
    const row = this.#db
      .prepare('SELECT base FROM climb_bases WHERE project_id = ? AND climb_id = ?')
      .get(this.#projectId, climbId) as { base: string } | undefined
    return row ? parsed<ClimbBase | null>(row.base, null) : null
  }

  saveBase(climbId: string, base: ClimbBase, at: number) {
    this.#db
      .prepare('INSERT OR IGNORE INTO climb_bases (project_id, climb_id, base, created_at) VALUES (?, ?, ?, ?)')
      .run(this.#projectId, climbId, JSON.stringify(base), at)
  }

  draft(climbId: string, round: number): DraftPanel[] | null {
    const row = this.#db
      .prepare('SELECT panels FROM climb_drafts WHERE project_id = ? AND climb_id = ? AND round = ?')
      .get(this.#projectId, climbId, round) as { panels: string } | undefined
    return row ? parsed<DraftPanel[]>(row.panels, []) : null
  }

  draftRounds(climbId: string): number[] {
    const rows = this.#db
      .prepare('SELECT round FROM climb_drafts WHERE project_id = ? AND climb_id = ? ORDER BY round')
      .all(this.#projectId, climbId) as { round: number }[]
    return rows.map((row) => row.round)
  }

  saveDraft(climbId: string, round: number, panels: readonly DraftPanel[], at: number) {
    this.#db
      .prepare(
        `INSERT INTO climb_drafts (project_id, climb_id, round, panels, saved_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (project_id, climb_id, round) DO UPDATE SET panels = excluded.panels, saved_at = excluded.saved_at`,
      )
      .run(this.#projectId, climbId, round, JSON.stringify(panels), at)
  }

  decisions(climbId: string): StoredDecision[] {
    const rows = this.#db
      .prepare(
        'SELECT round, item, decision, mapping, at FROM climb_decisions WHERE project_id = ? AND climb_id = ? ORDER BY at',
      )
      .all(this.#projectId, climbId) as { round: number; item: string; decision: string; mapping: string; at: number }[]
    return rows.flatMap((row) =>
      (DECISIONS as readonly string[]).includes(row.decision)
        ? [
            {
              round: row.round,
              item: row.item,
              decision: row.decision as Decision,
              mapping: parsed<Mapping>(row.mapping, {}),
              at: row.at,
            },
          ]
        : [],
    )
  }

  decide(climbId: string, decisions: readonly StoredDecision[]) {
    const insert = this.#db.prepare(
      `INSERT INTO climb_decisions (project_id, climb_id, round, item, decision, mapping, at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (project_id, climb_id, round, item) DO UPDATE SET decision = excluded.decision, mapping = excluded.mapping, at = excluded.at`,
    )
    for (const each of decisions)
      insert.run(this.#projectId, climbId, each.round, each.item, each.decision, JSON.stringify(each.mapping), each.at)
  }

  undecide(climbId: string, round: number, items: readonly string[]) {
    const remove = this.#db.prepare(
      'DELETE FROM climb_decisions WHERE project_id = ? AND climb_id = ? AND round = ? AND item = ?',
    )
    for (const item of items) remove.run(this.#projectId, climbId, round, item)
  }
}
