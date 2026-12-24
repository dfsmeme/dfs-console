import {
  PANEL_SCOPES,
  PANEL_TOOLS,
  type PanelProjectAccess,
  type PanelProjects,
  type PanelScope,
} from '../../../shared/codex-panel'
import type { PanelClient } from './data'

export interface Listed extends PanelProjects {
  gains: Readonly<Record<string, number>>
}

const EMPTY: Listed = { projects: [], thread: null, grants: false, gains: {} }

const rank = (access: PanelProjectAccess | null) => (access ? PANEL_SCOPES.indexOf(access.scope) : -1)

export function widened(before: PanelProjectAccess | null, after: PanelProjectAccess | null) {
  return rank(after) > rank(before) || (!!after?.library && !before?.library)
}

export class Listing {
  readonly #client: Pick<PanelClient, 'call'>
  readonly #listeners = new Set<() => void>()
  #now = EMPTY
  #thread: string | null = null
  #issued = 0
  #applied = 0

  constructor(client: Pick<PanelClient, 'call'>) {
    this.#client = client
  }

  get thread() {
    return this.#thread
  }

  readonly now = () => this.#now

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  async refresh() {
    this.#issued += 1
    const ticket = this.#issued
    this.#take(ticket, await this.#client.call<PanelProjects>(PANEL_TOOLS.projects))
  }

  async see(thread: string | null) {
    if (thread === this.#thread) return
    this.#thread = thread
    await this.refresh()
  }

  async change(project: string, scope: PanelScope | null, library: boolean) {
    const from = this.#thread
    const next = await this.#client.call<PanelProjects>(PANEL_TOOLS.access, { project, scope, library })
    if (from !== this.#thread) return
    this.#issued += 1
    this.#take(this.#issued, next)
  }

  #take(ticket: number, next: PanelProjects) {
    if (ticket < this.#applied) return
    this.#applied = ticket
    const before = new Map(this.#now.projects.map(({ id, access }) => [id, access]))
    const gained = next.projects.filter(({ id, access }) => before.has(id) && widened(before.get(id) ?? null, access))
    const { gains } = this.#now
    this.#thread = next.thread
    this.#now = {
      ...next,
      gains: gained.length
        ? { ...gains, ...Object.fromEntries(gained.map(({ id }) => [id, (gains[id] ?? 0) + 1])) }
        : gains,
    }
    for (const listen of this.#listeners) listen()
  }
}
