import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { sep } from 'node:path'
import type { PanelBinding } from '../../shared/codex-panel.ts'
import type { Database } from '../db.ts'

type Kept = 'chosen' | 'none' | 'opened' | 'fork' | 'folder'

interface Row {
  project_id: string | null
  origin: Kept
}

export interface Conversation {
  thread: string | null
  cwd: string | null
  forkedFrom: string | null
}

export interface BindHow {
  origin?: 'chosen' | 'opened'
  carry?: boolean
}

export interface BindingsDeps {
  db: Database
  projects: { list: () => { id: string }[]; resolve: (id: string) => { dir: string } }
  now: () => number
}

const UNBOUND: PanelBinding = { project: null, origin: null, near: [] }

function realOf(read: () => string) {
  try {
    return realpathSync(read())
  } catch {
    return null
  }
}

const within = (path: string, dir: string) => path === dir || path.startsWith(dir.endsWith(sep) ? dir : dir + sep)

export class CodexBindings {
  readonly #deps: BindingsDeps

  constructor(deps: BindingsDeps) {
    this.#deps = deps
  }

  current({ thread, cwd, forkedFrom }: Conversation): PanelBinding {
    if (!thread) return UNBOUND
    const row = this.#row(thread)
    if (row && row.origin !== 'folder') {
      if (row.project_id) return { project: row.project_id, origin: row.origin, near: [] }
      return { ...UNBOUND, origin: row.origin === 'none' ? 'none' : 'gone' }
    }
    const parent = forkedFrom && forkedFrom !== thread ? this.#row(forkedFrom) : undefined
    if (parent?.project_id && parent.origin !== 'folder') return this.#keep(thread, parent.project_id, 'fork')
    const { inside, near } = this.#located(cwd)
    if (inside) return this.#keep(thread, inside, 'folder', row)
    if (row?.project_id) return { project: row.project_id, origin: 'folder', near: [] }
    if (parent?.project_id) return this.#keep(thread, parent.project_id, 'fork')
    return { ...UNBOUND, near }
  }

  knows(thread: string | null) {
    return thread !== null && this.#row(thread) !== undefined
  }

  bind(thread: string, project: string | null, { origin = 'chosen', carry = false }: BindHow = {}) {
    const decided = this.#row(thread)?.origin
    if (carry && (decided === 'chosen' || decided === 'none')) return
    this.#keep(thread, project, project ? origin : 'none')
  }

  #row(thread: string) {
    return this.#deps.db.prepare('SELECT project_id, origin FROM codex_bindings WHERE thread = ?').get(thread) as
      | Row
      | undefined
  }

  #keep(thread: string, project: string | null, origin: Kept, known?: Row): PanelBinding {
    if (known?.project_id !== project || known.origin !== origin)
      this.#deps.db
        .prepare('INSERT OR REPLACE INTO codex_bindings (thread, project_id, origin, bound_at) VALUES (?, ?, ?, ?)')
        .run(thread, project, origin, this.#deps.now())
    return { project, origin, near: [] }
  }

  #located(cwd: string | null) {
    const here = cwd && realOf(() => cwd)
    if (!here) return { inside: null, near: [] }
    const dirs = this.#deps.projects.list().flatMap(({ id }) => {
      const dir = realOf(() => this.#deps.projects.resolve(id).dir)
      return dir ? [{ id, dir }] : []
    })
    const around = dirs.filter(({ dir }) => within(here, dir))
    const deepest = Math.max(0, ...around.map(({ dir }) => dir.length))
    const [inside, ...same] = around.filter(({ dir }) => dir.length === deepest)
    if (inside && !same.length) return { inside: inside.id, near: [] }
    if (inside) return { inside: null, near: [inside, ...same].map(({ id }) => id) }
    if (within(realOf(homedir) ?? homedir(), here)) return { inside: null, near: [] }
    return { inside: null, near: dirs.filter(({ dir }) => within(dir, here)).map(({ id }) => id) }
  }
}
