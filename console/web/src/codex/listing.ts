import {
  PANEL_SCOPES,
  PANEL_TOOLS,
  type PanelBinding,
  type PanelProjectAccess,
  type PanelProjects,
  type PanelScope,
} from '../../../shared/codex-panel'
import type { PanelClient } from './data'

export interface Listed extends PanelProjects {
  choosing: boolean
  gains: Readonly<Record<string, number>>
}

const UNBOUND: PanelBinding = { project: null, origin: null, near: [] }
const EMPTY: Listed = {
  projects: [],
  bound: UNBOUND,
  own: false,
  thread: null,
  grants: false,
  gains: {},
  choosing: false,
}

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
  #wanted: { project: string | null; carry: boolean } | null = null
  #choosing: Promise<void> | null = null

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

  choose(project: string | null, carry = false) {
    this.#wanted = { project, carry }
    if (!this.#choosing) {
      this.#show({ ...this.#now, choosing: true })
      this.#choosing = this.#bindLatest().finally(() => {
        this.#choosing = null
        this.#show({ ...this.#now, choosing: false })
      })
    }
    return this.#choosing
  }

  async #bindLatest() {
    while (this.#wanted) {
      const wanted = this.#wanted
      this.#wanted = null
      try {
        await this.#write(PANEL_TOOLS.bind, wanted)
      } catch (problem) {
        if (!this.#wanted) throw problem
      }
    }
  }

  change(project: string, scope: PanelScope | null, library: boolean) {
    return this.#write(PANEL_TOOLS.access, { project, scope, library })
  }

  async create(slug: string, title: string) {
    return (await this.#write(PANEL_TOOLS.create, { slug, title })).created ?? null
  }

  async #write(tool: string, args: Record<string, unknown>) {
    const from = this.#thread
    const next = await this.#client.call<PanelProjects>(tool, args)
    if (from !== this.#thread) return next
    this.#issued += 1
    this.#take(this.#issued, next)
    return next
  }

  #take(ticket: number, next: PanelProjects) {
    if (ticket < this.#applied) return
    this.#applied = ticket
    const before = new Map(this.#now.projects.map(({ id, access }) => [id, access]))
    const gained = next.projects.filter(({ id, access }) => before.has(id) && widened(before.get(id) ?? null, access))
    const { gains } = this.#now
    this.#thread = next.thread
    this.#show({
      ...next,
      choosing: this.#now.choosing,
      gains: gained.length
        ? { ...gains, ...Object.fromEntries(gained.map(({ id }) => [id, (gains[id] ?? 0) + 1])) }
        : gains,
    })
  }

  #show(next: Listed) {
    this.#now = next
    for (const listen of this.#listeners) listen()
  }
}
