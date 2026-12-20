import { copyOf } from '@dfs/contracts'
import {
  type IdleReason,
  isMaintenanceHour,
  MAINTENANCE_DEFAULT_HOUR,
  MAINTENANCE_HOURS,
  MAINTENANCE_TICK_MS,
  type MaintenanceBlock,
  type MaintenanceRun,
  type MaintenanceState,
  maintenanceBlockText,
  type UpdateOutcome,
} from '@dfs/contracts/desktop'
import { maintenanceCopy } from './copy/maintenance.ts'
import { readUpdateObject, writeUpdateFile } from './store.ts'

export const MAINTENANCE_FILE = 'maintenance.json'

export interface MaintenanceSettings {
  enabled: boolean
  startHour: number
}

export function readMaintenance(file: string): MaintenanceSettings {
  const raw = readUpdateObject(file).maintenance as { enabled?: unknown; startHour?: unknown } | undefined
  return {
    enabled: raw?.enabled === true,
    startHour: isMaintenanceHour(raw?.startHour) ? raw.startHour : MAINTENANCE_DEFAULT_HOUR,
  }
}

export function writeMaintenance(file: string, settings: MaintenanceSettings) {
  return writeUpdateFile(file, { ...readUpdateObject(file), maintenance: settings })
}

const HOUR_MS = 60 * 60 * 1000

export interface MaintenanceWindow {
  start: number
  end: number
}

function startOn(day: Date, hour: number) {
  const start = new Date(day)
  start.setHours(hour, 0, 0, 0)
  return start.getTime()
}

function windowFrom(start: number, hours: number): MaintenanceWindow {
  const end = new Date(start)
  end.setHours(end.getHours() + hours)
  return { start, end: end.getTime() }
}

export function windowAt(now: number, startHour: number, hours = MAINTENANCE_HOURS): MaintenanceWindow | null {
  const today = new Date(now)
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  for (const day of [today, yesterday]) {
    const window = windowFrom(startOn(day, startHour), hours)
    if (now >= window.start && now < window.end) return window
  }
  return null
}

export function nextWindow(now: number, startHour: number, hours = MAINTENANCE_HOURS): MaintenanceWindow {
  const day = new Date(now)
  let start = startOn(day, startHour)
  if (start <= now) {
    day.setDate(day.getDate() + 1)
    start = startOn(day, startHour)
  }
  return windowFrom(start, hours)
}

interface Night {
  end: number
  block: MaintenanceBlock
  at: number
}

interface MaintenanceRecord {
  deferredNights: number
  lastBlock: MaintenanceBlock | null
  lastBlockAt: number | null
  last: MaintenanceRun | null
  night: Night | null
  attempt: MaintenanceRun | null
}

function readRecord(file: string): MaintenanceRecord {
  const raw = readUpdateObject(file) as Partial<MaintenanceRecord>
  return {
    deferredNights: Number.isInteger(raw.deferredNights) ? Math.max(0, raw.deferredNights as number) : 0,
    lastBlock: typeof raw.lastBlock === 'string' ? raw.lastBlock : null,
    lastBlockAt: typeof raw.lastBlockAt === 'number' ? raw.lastBlockAt : null,
    last: raw.last ?? null,
    night: raw.night ?? null,
    attempt: raw.attempt ?? null,
  }
}

export interface Pending {
  version: string
}

export interface MaintenanceOptions {
  settingsFile: string
  recordFile: string
  current: string
  timeZone?: string
  now?: () => number
  available: () => boolean
  pending: () => Pending | null
  idle: () => Promise<IdleReason[]>
  verify: () => Promise<boolean>
  install: () => Promise<boolean | MaintenanceBlock>
  onChange: () => void
  onLog?: (message: string) => void
  onStoreError?: (message: string) => void
}

export class Maintenance {
  readonly #options: MaintenanceOptions
  readonly #now: () => number
  #settings: MaintenanceSettings
  #record: MaintenanceRecord
  #timer: ReturnType<typeof setTimeout> | null = null
  #started = false
  #ticking: Promise<void> | null = null

  constructor(options: MaintenanceOptions) {
    this.#options = options
    this.#now = options.now ?? Date.now
    this.#settings = readMaintenance(options.settingsFile)
    this.#record = readRecord(options.recordFile)
  }

  state(): MaintenanceState {
    this.#settle()
    return {
      ...this.#settings,
      hours: MAINTENANCE_HOURS,
      timeZone: this.#options.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      available: this.#options.available(),
      deferredNights: this.#record.deferredNights,
      lastBlock: this.#record.lastBlock,
      lastBlockAt: this.#record.lastBlockAt,
      last: this.#record.last,
    }
  }

  get active() {
    return this.#settings.enabled && this.#options.available()
  }

  reload() {
    const settings = readMaintenance(this.#options.settingsFile)
    if (settings.enabled === this.#settings.enabled && settings.startHour === this.#settings.startHour) return
    this.#settings = settings
    this.#settingsChanged()
  }

  #settingsChanged() {
    if (!this.#settings.enabled) this.#record.night = null
    this.#save()
    this.#options.onChange()
    this.#arm(0)
  }

  abandon(block: MaintenanceBlock) {
    this.#record.attempt = null
    const window = windowAt(this.#now(), this.#settings.startHour)
    if (window) this.#defer(window, block)
    else this.#block(block, this.#now())
    this.#save()
    this.#options.onChange()
    this.#arm()
  }

  set(patch: Partial<MaintenanceSettings>) {
    if (patch.enabled !== undefined) this.#settings.enabled = patch.enabled
    if (patch.startHour !== undefined) this.#settings.startHour = patch.startHour
    const error = writeMaintenance(this.#options.settingsFile, this.#settings)
    if (error) this.#options.onStoreError?.(error)
    this.#settingsChanged()
  }

  outcome(outcome: UpdateOutcome | null, fresh = true) {
    const attempt = this.#record.attempt
    if (!fresh && !(attempt && outcome && outcome.at >= attempt.at)) return
    if (outcome?.kind === 'installed') {
      if (attempt && outcome.to === attempt.to) this.#record.last = { ...attempt, at: outcome.at }
      this.#record.deferredNights = 0
      this.#record.lastBlock = null
      this.#record.lastBlockAt = null
      this.#record.night = null
    } else if (attempt && outcome && outcome.to === attempt.to) {
      this.#block('rolled-back', attempt.at)
    }
    if (!attempt || outcome?.to === attempt.to) this.#record.attempt = null
    this.#save()
    this.#options.onChange()
  }

  start() {
    if (this.#started) return
    this.#started = true
    this.#arm(0)
  }

  stop() {
    this.#started = false
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = null
  }

  tick(): Promise<void> {
    this.#ticking ??= this.#tick().finally(() => {
      this.#ticking = null
    })
    return this.#ticking
  }

  async #tick() {
    const before = JSON.stringify(this.#record)
    this.#settle()
    try {
      if (!this.active) return
      const window = windowAt(this.#now(), this.#settings.startHour)
      if (!window) return
      const pending = this.#options.pending()
      if (!pending) {
        this.#record.deferredNights = 0
        this.#record.night = null
        return
      }
      const first = await this.#options.idle()
      if (first.length) return this.#defer(window, first[0] as IdleReason)
      if (!(await this.#options.verify())) return this.#defer(window, 'package')
      const again = await this.#options.idle()
      if (again.length) return this.#defer(window, again[0] as IdleReason)
      if (!this.active || this.#options.pending()?.version !== pending.version) return
      this.#record.attempt = { at: this.#now(), from: this.#options.current, to: pending.version }
      this.#save()
      this.#options.onLog?.(copyOf(maintenanceCopy).installing(pending.version))
      const installed = await this.#options.install()
      if (installed !== true) {
        this.#record.attempt = null
        this.#defer(window, installed === false ? 'package' : installed)
      }
    } finally {
      if (JSON.stringify(this.#record) !== before) {
        this.#save()
        this.#options.onChange()
      }
      this.#arm()
    }
  }

  #block(block: MaintenanceBlock, at: number) {
    this.#record.lastBlock = block
    this.#record.lastBlockAt = at
  }

  #defer(window: MaintenanceWindow, block: MaintenanceBlock) {
    const at = this.#now()
    this.#block(block, at)
    this.#record.night = { end: window.end, block, at }
    this.#options.onLog?.(copyOf(maintenanceCopy).waiting(maintenanceBlockText(block)))
  }

  #settle() {
    const night = this.#record.night
    if (!night || this.#now() < night.end) return
    this.#record.deferredNights += 1
    this.#record.night = null
  }

  #arm(delay?: number) {
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = null
    if (!this.#started) return
    const now = this.#now()
    let wait = delay
    if (wait === undefined) {
      const window = windowAt(now, this.#settings.startHour)
      const night = this.#record.night
      const candidates = [
        window
          ? Math.min(MAINTENANCE_TICK_MS, window.end - now)
          : nextWindow(now, this.#settings.startHour).start - now,
      ]
      if (night && night.end > now) candidates.push(night.end - now)
      wait = Math.max(0, Math.min(...candidates))
    }
    this.#timer = setTimeout(
      () => {
        this.#timer = null
        void this.tick()
      },
      Math.min(wait, 24 * HOUR_MS),
    )
    this.#timer.unref?.()
  }

  #save() {
    const error = writeUpdateFile(this.#options.recordFile, this.#record)
    if (error) this.#options.onStoreError?.(error)
  }
}
