import {
  checkSettingValue,
  copyOf,
  type LocalizedText,
  type SettingApplies,
  type SettingInput,
  SettingKey,
} from '@dfs/contracts'
import type { z } from 'zod'
import type {
  ConsoleEvent,
  SettingInfo,
  SettingJson,
  SettingNote,
  SettingSource,
  SettingsSectionInfo,
  SettingsSnapshot,
} from '../shared/api.ts'
import { settingsCopy } from './copy/settings.ts'
import { type Database, transaction } from './db.ts'

export type Env = Record<string, string | undefined>

export type JsonCheck = { ok: true; value: SettingJson } | { ok: false; error: string }

export interface JsonInput {
  type: 'json'
  schema: z.ZodType<SettingJson>
}

export interface SettingStorage {
  write(value: SettingJson, previous: SettingJson): SettingJson
  reset(previous: SettingJson): void
  revisions?(value: SettingJson): string[]
}

export interface SettingDefinition {
  key: string
  section: string
  label: LocalizedText
  description?: LocalizedText
  group?: LocalizedText
  input: SettingInput | JsonInput
  path?: boolean
  pick?: 'projects' | 'config'
  secret?: boolean
  defaultValue: SettingJson
  applies?: SettingApplies
  env?: { name: string; parse: (raw: string) => SettingJson }
  check?: (value: SettingJson) => JsonCheck
  note?: (value: SettingJson) => SettingNote | null
  storage?: SettingStorage
  restart?: SettingRestart
}

export interface SettingRestart {
  pending: () => number
  run: () => number
}

export function checkDefinitionValue(input: SettingInput | JsonInput, value: unknown): JsonCheck {
  if (input.type !== 'json') return checkSettingValue(input, value)
  const parsed = input.schema.safeParse(value)
  if (parsed.success) return { ok: true, value: parsed.data }
  return { ok: false, error: parsed.error.issues[0]?.message ?? copyOf(settingsCopy).badFormat }
}

export function sameSettingValue(left: SettingJson, right: SettingJson) {
  return JSON.stringify(left) === JSON.stringify(right)
}

export class SettingError extends Error {
  readonly status: 400 | 404 | 409

  constructor(status: 400 | 404 | 409, message: string) {
    super(message)
    this.status = status
  }
}

type Listener = (value: SettingJson) => void

export interface SettingsOptions {
  db: Database
  env?: Env
  publish?: (event: ConsoleEvent) => void
  now?: () => number
}

export class Settings {
  readonly #db: Database
  readonly #env: Env
  readonly #publish: (event: ConsoleEvent) => void
  readonly #now: () => number
  readonly #definitions = new Map<string, SettingDefinition>()
  readonly #sections: SettingsSectionInfo[] = []
  readonly #listeners = new Map<string, Set<Listener>>()
  readonly #savedBy = new Map<string, Map<string, string>>()

  constructor({ db, env = process.env, publish = () => {}, now = Date.now }: SettingsOptions) {
    this.#db = db
    this.#env = env
    this.#publish = publish
    this.#now = now
  }

  defineSection(section: SettingsSectionInfo) {
    if (this.#sections.some((existing) => existing.id === section.id))
      throw new Error(`Duplicate section: ${section.id}`)
    this.#sections.push(section)
  }

  define(...definitions: SettingDefinition[]) {
    for (const definition of definitions) {
      if (!SettingKey.safeParse(definition.key).success) throw new Error(`Invalid setting key: ${definition.key}`)
      if (this.#definitions.has(definition.key)) throw new Error(`Duplicate setting: ${definition.key}`)
      if (!this.#sections.some((section) => section.id === definition.section)) {
        throw new Error(`Setting ${definition.key} uses an unregistered section: ${definition.section}`)
      }
      if (!checkDefinitionValue(definition.input, definition.defaultValue).ok) {
        throw new Error(`Invalid default for setting ${definition.key}`)
      }
      this.#definitions.set(definition.key, definition)
    }
  }

  #definition(key: string) {
    const definition = this.#definitions.get(key)
    if (!definition) throw new SettingError(404, copyOf(settingsCopy).notFound)
    return definition
  }

  #envRaw(definition: SettingDefinition) {
    if (!definition.env) return undefined
    const raw = this.#env[definition.env.name]
    return raw ? raw : undefined
  }

  #stored(definition: SettingDefinition) {
    const row = this.#db.prepare('SELECT value FROM settings WHERE key = ?').get(definition.key) as
      | { value: string }
      | undefined
    if (!row) return undefined
    let parsed: unknown
    try {
      parsed = JSON.parse(row.value)
    } catch {
      return undefined
    }
    const checked = checkDefinitionValue(definition.input, parsed)
    return checked.ok ? checked.value : undefined
  }

  #resolve(definition: SettingDefinition): { value: SettingJson; source: SettingSource } {
    const raw = this.#envRaw(definition)
    if (raw !== undefined && definition.env) return { value: definition.env.parse(raw), source: 'env' }
    const stored = this.#stored(definition)
    if (stored !== undefined) return { value: stored, source: 'stored' }
    return { value: definition.defaultValue, source: 'default' }
  }

  get<T extends SettingJson = SettingJson>(key: string) {
    return this.#resolve(this.#definition(key)).value as T
  }

  info(key: string): SettingInfo {
    const definition = this.#definition(key)
    const { value, source } = this.#resolve(definition)
    const revisions = definition.storage?.revisions?.(value)
    const savedBy = this.#savedBy.get(key)
    return {
      key: definition.key,
      section: definition.section,
      label: definition.label,
      description: definition.description ?? null,
      group: definition.group ?? null,
      input: definition.input.type === 'json' ? { type: 'json' } : definition.input,
      path: definition.path ?? false,
      pick: definition.pick ?? null,
      ...(definition.secret ? { secret: true } : {}),
      defaultValue: definition.defaultValue,
      applies: definition.applies ?? 'now',
      env: definition.env?.name ?? null,
      value,
      source,
      note: definition.note?.(value) ?? null,
      pendingRestarts: definition.restart?.pending() ?? 0,
      ...(revisions ? { revisions, savedBy: revisions.map((revision) => savedBy?.get(revision) ?? null) } : {}),
    }
  }

  snapshot(): SettingsSnapshot {
    return {
      sections: this.#sections.map((section) => ({ ...section })),
      settings: [...this.#definitions.keys()].map((key) => this.info(key)),
    }
  }

  #writable(key: string) {
    const definition = this.#definition(key)
    if (this.#envRaw(definition) !== undefined && definition.env) {
      throw new SettingError(409, copyOf(settingsCopy).envOverride(definition.env.name))
    }
    return definition
  }

  #checked(definition: SettingDefinition, value: unknown) {
    const checked = checkDefinitionValue(definition.input, value)
    if (!checked.ok) throw new SettingError(400, checked.error)
    const extra = definition.check ? definition.check(checked.value) : checked
    if (!extra.ok) throw new SettingError(400, extra.error)
    return extra.value
  }

  #write(key: string, value: SettingJson) {
    this.#db
      .prepare(
        'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      )
      .run(key, JSON.stringify(value), this.#now())
  }

  set(key: string, value: unknown, attempt?: string): SettingInfo {
    const definition = this.#writable(key)
    const checked = this.#checked(definition, value)
    const previous = this.get(key)
    const revisions = definition.storage?.revisions?.(previous)
    this.#write(key, definition.storage ? definition.storage.write(checked, previous) : checked)
    if (revisions) this.#noteAttempt(definition, revisions, attempt)
    return this.#changed([[key, previous, revisions]])[0] as SettingInfo
  }

  #noteAttempt({ key, storage }: SettingDefinition, previous: string[], attempt?: string) {
    const known = this.#savedBy.get(key)
    const savedBy = new Map<string, string>()
    for (const revision of storage?.revisions?.(this.get(key)) ?? []) {
      const author = previous.includes(revision) ? known?.get(revision) : attempt
      if (author) savedBy.set(revision, author)
    }
    this.#savedBy.set(key, savedBy)
  }

  outdated(key: string, revisions: string[]) {
    const current = this.info(key).revisions
    return current !== undefined && !sameSettingValue(current, revisions)
  }

  setTogether(values: Record<string, unknown>): SettingInfo[] {
    const changes = Object.entries(values)
      .map(([key, value]) => ({ key, value: this.#checked(this.#writable(key), value), previous: this.get(key) }))
      .filter((change) => !sameSettingValue(change.value, change.previous))
    if (!changes.length) return []
    transaction(this.#db, () => {
      for (const { key, value } of changes) this.#write(key, value)
    })
    return this.#changed(changes.map(({ key, previous }) => [key, previous]))
  }

  reset(key: string): SettingInfo {
    const definition = this.#writable(key)
    const previous = this.get(key)
    definition.storage?.reset(previous)
    this.#db.prepare('DELETE FROM settings WHERE key = ?').run(key)
    return this.#changed([[key, previous]])[0] as SettingInfo
  }

  #changed(changes: [key: string, previous: SettingJson, revisions?: string[]][]) {
    const settings = changes.map(([key]) => this.info(key))
    this.#publish({ type: 'settings', settings })
    for (const [index, [key, previous, before]] of changes.entries()) {
      const { value, revisions = [] } = settings[index] as SettingInfo
      if (sameSettingValue(value, previous) && (!before || sameSettingValue(revisions, before))) continue
      for (const listener of this.#listeners.get(key) ?? []) {
        try {
          listener(value)
        } catch (error) {
          console.error(`Setting ${key} failed to apply:`, error)
        }
      }
    }
    return settings
  }

  moveStored(from: string, to: string) {
    this.#definition(to)
    transaction(this.#db, () => {
      this.#db
        .prepare(
          'INSERT INTO settings (key, value, updated_at) SELECT ?, value, updated_at FROM settings WHERE key = ? ON CONFLICT(key) DO NOTHING',
        )
        .run(to, from)
      this.#db.prepare('DELETE FROM settings WHERE key = ?').run(from)
    })
  }

  keepDefault(key: string, value: SettingJson) {
    this.#definition(key)
    this.#db
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING')
      .run(key, JSON.stringify(value), this.#now())
  }

  restart(key: string) {
    const definition = this.#definition(key)
    if (!definition.restart) throw new SettingError(404, copyOf(settingsCopy).noRestart)
    return definition.restart.run()
  }

  refresh(key: string) {
    this.#publish({ type: 'settings', settings: [this.info(key)] })
  }

  onChange(key: string, listener: Listener) {
    this.#definition(key)
    let listeners = this.#listeners.get(key)
    if (!listeners) {
      listeners = new Set()
      this.#listeners.set(key, listeners)
    }
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
}
