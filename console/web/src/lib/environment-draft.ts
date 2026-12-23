import { randomUuid } from '@dfs/ui/lib/random-uuid'
import type { ProviderEnvironmentVariable, SettingInfo } from '../../../shared/api'
import { warnUnsaved } from './unsaved-guard'

const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/
const MAX_ATTEMPTS = 5

export interface StoredVariable extends ProviderEnvironmentVariable {
  revision: string
  savedBy: string | null
}

export interface EnvironmentRow {
  id: string
  name: string
  value: string
  sensitive: boolean
  base: StoredVariable | null
  held: boolean
}

export interface EnvironmentView {
  rows: EnvironmentRow[]
  changed: string[]
  deleted: string[]
  undeleted: string[]
  badName: boolean
  failure: string | null
}

export type SaveVariables = (
  value: ProviderEnvironmentVariable[],
  revisions: string[],
  attempt: string,
) => Promise<StoredVariable[]>

export class VariablesOutdated extends Error {
  readonly latest: StoredVariable[]

  constructor(message: string, latest: StoredVariable[]) {
    super(message)
    this.latest = latest
  }
}

export function storedVariables(
  setting: Pick<SettingInfo, 'value' | 'revisions' | 'savedBy'> | undefined,
): StoredVariable[] {
  const variables = (setting?.value ?? []) as unknown as ProviderEnvironmentVariable[]
  return variables.map((variable, index) => ({
    ...variable,
    revision: setting?.revisions?.[index] ?? '',
    savedBy: setting?.savedBy?.[index] ?? null,
  }))
}

const nameOf = (row: EnvironmentRow) => row.name.trim()

function dirty(row: EnvironmentRow) {
  const { base } = row
  if (!base) return Boolean(nameOf(row) || row.value)
  if (nameOf(row) !== base.name || row.sensitive !== base.sensitive) return true
  return row.value !== (base.sensitive ? '' : (base.value ?? ''))
}

const complete = (row: EnvironmentRow) => NAME_PATTERN.test(nameOf(row)) && (!row.sensitive || row.value !== '')

const misnamed = (row: EnvironmentRow) =>
  !NAME_PATTERN.test(nameOf(row)) && Boolean(nameOf(row) || row.value || row.base)

export const rowSaved = (row: EnvironmentRow) => Boolean(row.base?.sensitive) && !dirty(row)

function follow(row: EnvironmentRow, stored: StoredVariable): EnvironmentRow {
  return {
    ...row,
    name: stored.name,
    value: stored.sensitive ? '' : (stored.value ?? ''),
    sensitive: stored.sensitive,
    base: stored,
  }
}

function landed(row: EnvironmentRow, sent: EnvironmentRow, stored: StoredVariable): EnvironmentRow {
  const same = row.name === sent.name && row.value === sent.value && row.sensitive === sent.sensitive
  return same ? follow(row, stored) : { ...row, base: stored }
}

function entryOf(row: EnvironmentRow): ProviderEnvironmentVariable {
  return { name: nameOf(row), sensitive: row.sensitive, value: row.value }
}

let rowId = 0

function newRow(sensitive: boolean): EnvironmentRow {
  return { id: `provider-env-${rowId++}`, name: '', value: '', sensitive, base: null, held: false }
}

export class EnvironmentDraft {
  readonly #save: SaveVariables
  readonly #listeners = new Set<() => void>()
  #stored: StoredVariable[]
  #waiting: StoredVariable[] | null = null
  #rows: EnvironmentRow[] = []
  #removed: StoredVariable[] = []
  #undeleted: string[] = []
  #failure: string | null = null
  readonly #unanswered = new Map<string, EnvironmentRow[]>()
  #sending = false
  #queue: Promise<void> = Promise.resolve()
  #view!: EnvironmentView

  constructor(stored: StoredVariable[], save: SaveVariables) {
    this.#stored = stored
    this.#save = save
    this.#refresh()
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  readonly view = () => this.#view

  get unsettled() {
    return this.#sending || this.#pending()
  }

  get settled() {
    return this.#queue
  }

  absorb(stored: StoredVariable[]) {
    if (this.#sending) this.#waiting = stored
    else if (JSON.stringify(stored) !== JSON.stringify(this.#stored)) {
      this.#stored = stored
      this.#refresh()
    }
  }

  hold(id: string | null) {
    if (this.#rows.every((row) => row.held === (row.id === id))) return
    this.#rows = this.#rows.map((row) => ({ ...row, held: row.id === id }))
    this.#refresh()
  }

  add() {
    this.#rows = [...this.#rows, newRow(true)]
    this.#refresh()
  }

  update(id: string, patch: Partial<Pick<EnvironmentRow, 'name' | 'value' | 'sensitive'>>) {
    this.#rows = this.#rows.map((row) => (row.id === id ? { ...row, ...patch, held: false } : row))
    this.#commit()
  }

  put({ name, sensitive }: { name: string; sensitive: boolean }, value: string, seen: string | null) {
    const row = this.#rows.find((candidate) => nameOf(candidate) === name)
    const current = row?.base?.revision ?? null
    if (row && (dirty(row) || current === seen)) {
      if (value || (sensitive && row.base)) this.update(row.id, { value })
      else this.remove(row.id)
      return true
    }
    if (!value) {
      if (row) this.#undeleted = [name]
      this.#refresh()
      return false
    }
    const base = current === seen ? null : { ...row?.base, name, sensitive, revision: seen ?? '', savedBy: null }
    const next = { ...(row ?? newRow(sensitive)), value, base }
    this.#rows = row
      ? this.#rows.map((candidate) => (candidate === row ? next : candidate))
      : [...this.#rows, { ...next, name }]
    this.#commit()
    return true
  }

  remove(id: string) {
    const base = this.#rows.find((row) => row.id === id)?.base
    if (base) this.#removed = [...this.#removed, base]
    this.#rows = this.#rows.filter((row) => row.id !== id)
    this.#commit()
  }

  retry() {
    const overwritten: StoredVariable[] = []
    this.#rows = this.#rows.map((row) => {
      if (!this.#conflicting(row)) return row
      const base = row.base && this.#find(row.base.name)
      const target = this.#taken(row)
      if (base && target) overwritten.push(target)
      return { ...row, base: base ?? target ?? null }
    })
    this.#removed = [...this.#removed, ...overwritten]
    this.#commit()
  }

  takeStored() {
    this.#rows = this.#rows.flatMap((row) => {
      if (!this.#conflicting(row)) return [row]
      const latest = row.base ? this.#find(row.base.name) : this.#taken(row)
      return latest ? [follow(row, latest)] : []
    })
    this.#refresh()
  }

  #find(name: string) {
    return this.#stored.find((variable) => variable.name === name)
  }

  #pending() {
    return this.#removed.length > 0 || this.#rows.some(dirty)
  }

  #sentRows(stored: StoredVariable) {
    return stored.savedBy ? this.#unanswered.get(stored.savedBy) : undefined
  }

  #taken(row: EnvironmentRow) {
    const name = nameOf(row)
    if (name === row.base?.name) return undefined
    if (this.#removed.some((variable) => variable.name === name)) return undefined
    if (this.#rows.some((other) => other.id !== row.id && other.base?.name === name)) return undefined
    return this.#find(name)
  }

  #conflicting(row: EnvironmentRow) {
    if (!dirty(row) || !complete(row)) return false
    if (row.base && this.#find(row.base.name)?.revision !== row.base.revision) return true
    return this.#taken(row) !== undefined
  }

  #followed(row: EnvironmentRow): EnvironmentRow[] {
    const latest = row.base ? this.#find(row.base.name) : undefined
    if (!dirty(row)) {
      if (!row.base || row.held) return [row]
      return latest ? [follow(row, latest)] : []
    }
    const same = latest ?? this.#taken(row)
    if (!same) return [row]
    const sent = this.#sentRows(same)?.find((candidate) => candidate.id === row.id)
    if (sent) return [landed(row, sent, same)]
    const equal = !same.sensitive && !row.sensitive && same.name === nameOf(row) && same.value === row.value
    return [equal ? follow(row, same) : row]
  }

  #refresh() {
    this.#removed = this.#removed.filter((variable) => {
      const latest = this.#find(variable.name)
      if (latest && latest.revision !== variable.revision && !this.#sentRows(latest))
        this.#undeleted = [...this.#undeleted, variable.name]
      return latest?.revision === variable.revision
    })
    this.#rows = this.#rows.flatMap((row) => this.#followed(row))
    const conflicts = this.#rows.filter((row) => this.#conflicting(row))
    const shown = new Set([
      ...this.#removed.map((variable) => variable.name),
      ...this.#rows.flatMap((row) => (row.base ? [row.base.name] : [])),
      ...conflicts.map(nameOf),
    ])
    const added = this.#stored
      .filter((variable) => !shown.has(variable.name))
      .map((variable) => follow(newRow(variable.sensitive), variable))
    const drafts = this.#rows.findIndex((row) => !row.base)
    this.#rows = this.#rows.toSpliced(drafts < 0 ? this.#rows.length : drafts, 0, ...added)
    if (!this.#pending()) {
      this.#failure = null
      this.#unanswered.clear()
    }
    const gone = (row: EnvironmentRow) => row.base !== null && !this.#find(row.base.name) && !this.#taken(row)
    const names = (rows: EnvironmentRow[]) => rows.map((row) => row.base?.name ?? nameOf(row))
    this.#view = {
      rows: this.#rows,
      changed: names(conflicts.filter((row) => !gone(row))),
      deleted: names(conflicts.filter(gone)),
      undeleted: this.#undeleted,
      badName: this.#rows.some(misnamed),
      failure: this.#failure,
    }
    for (const listener of this.#listeners) listener()
  }

  #commit() {
    this.#failure = null
    this.#undeleted = []
    this.#refresh()
    this.#queue = this.#queue.then(() => this.#send())
  }

  #request() {
    if (this.#rows.some(misnamed)) return null
    const rows = this.#rows.filter((row) => dirty(row) && complete(row) && !this.#conflicting(row))
    const removed = this.#removed
    if (!rows.length && !removed.length) return null
    const value = this.#stored
      .filter((variable) => !removed.some((other) => other.name === variable.name))
      .map(({ revision: _, savedBy: __, ...variable }) => {
        const row = rows.find((candidate) => candidate.base?.name === variable.name)
        return row ? entryOf(row) : variable
      })
    return { rows, removed, value: [...value, ...rows.filter((row) => !row.base).map(entryOf)] }
  }

  async #send() {
    for (let attempt = 1; ; attempt++) {
      const request = this.#request()
      if (!request) return
      this.#sending = true
      const id = randomUuid()
      try {
        const latest = await this.#save(
          request.value,
          this.#stored.map((variable) => variable.revision),
          id,
        )
        this.#land(request.rows, request.removed, latest)
        return
      } catch (error) {
        const outdated = error instanceof VariablesOutdated
        if (outdated) this.#stored = error.latest
        else this.#unanswered.set(id, request.rows)
        if (!outdated || attempt === MAX_ATTEMPTS) {
          this.#failure = (error as Error).message
          return
        }
      } finally {
        this.#sending = false
        this.#stored = this.#waiting ?? this.#stored
        this.#waiting = null
        this.#refresh()
      }
    }
  }

  #land(sent: EnvironmentRow[], removed: StoredVariable[], latest: StoredVariable[]) {
    this.#stored = latest
    this.#removed = this.#removed.filter((variable) => !removed.includes(variable))
    for (const before of sent) {
      const stored = this.#find(nameOf(before))
      if (!stored) continue
      const row = this.#rows.find((candidate) => candidate.id === before.id)
      if (!row) {
        this.#removed = [...this.#removed.filter((variable) => variable !== before.base), stored]
        continue
      }
      const next = landed(row, before, stored)
      this.#rows = this.#rows.map((candidate) => (candidate === row ? next : candidate))
    }
  }
}

const drafts = new Map<string, EnvironmentDraft>()

warnUnsaved(() => [...drafts.values()].some((draft) => draft.unsettled))

export function environmentDraft(key: string, stored: StoredVariable[], save: SaveVariables) {
  const kept = drafts.get(key)
  if (kept?.unsettled) {
    kept.hold(null)
    return kept
  }
  const draft = new EnvironmentDraft(stored, save)
  drafts.set(key, draft)
  return draft
}
