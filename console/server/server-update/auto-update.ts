import { join } from 'node:path'
import type { IdleReason, MaintenanceBlock } from '@dfs/contracts/desktop'
import { MAINTENANCE_FILE, Maintenance, readMaintenance, writeMaintenance } from '@dfs/updater/maintenance'
import type { SystemctlResult } from '../service/systemd.ts'
import { type ServerLayout, updateCommand } from './layout.ts'
import type { MaintenanceLock } from './maintenance.ts'
import { failedRelease, switchOutcome } from './server-updates.ts'
import { isOpen, needsHandoff, readSwitch } from './switch-record.ts'

export const AUTO_SETTINGS_FILE = 'auto-update.json'
export const LOCK_SETTLE_MS = 5_000
export const SPAWN_WATCH_MS = 10 * 60_000

export function autoSettingsFile(layout: Pick<ServerLayout, 'stateDir'>) {
  return join(layout.stateDir, AUTO_SETTINGS_FILE)
}

export function readAutoUpdate(layout: Pick<ServerLayout, 'stateDir'>) {
  return readMaintenance(autoSettingsFile(layout))
}

export function writeAutoUpdate(
  layout: Pick<ServerLayout, 'stateDir'>,
  patch: { enabled?: boolean; startHour?: number },
) {
  return writeMaintenance(autoSettingsFile(layout), { ...readAutoUpdate(layout), ...patch })
}

export interface ReadyRelease {
  version: string
  confirm: boolean
}

export interface AutoUpdateDeps {
  layout: ServerLayout
  ready: () => ReadyRelease | null
  verify: () => Promise<boolean>
  idle: () => Promise<IdleReason[]>
  lock: MaintenanceLock
  run: (unit: string, command: string[]) => Promise<SystemctlResult>
  log: (line: string) => void
  onChange: () => void
  settleMs?: number
  watchMs?: number
  now?: () => number
}

export class AutoUpdate {
  readonly maintenance: Maintenance
  readonly #deps: AutoUpdateDeps

  constructor(deps: AutoUpdateDeps) {
    this.#deps = deps
    this.maintenance = new Maintenance({
      settingsFile: autoSettingsFile(deps.layout),
      recordFile: join(deps.layout.stateDir, MAINTENANCE_FILE),
      current: deps.layout.release,
      ...(deps.now ? { now: deps.now } : {}),
      available: () => true,
      pending: () => this.pending(),
      idle: deps.idle,
      verify: deps.verify,
      install: () => this.#install(),
      onChange: deps.onChange,
      onLog: deps.log,
      onStoreError: deps.log,
    })
    this.refresh()
  }

  refresh() {
    this.maintenance.outcome(switchOutcome(this.#deps.layout), false)
  }

  pending() {
    const ready = this.#deps.ready()
    if (!ready || ready.confirm || this.#deps.lock.locked) return null
    if (ready.version === failedRelease(switchOutcome(this.#deps.layout))) return null
    const { switchFile } = this.#deps.layout
    const open = readSwitch(switchFile)
    if (isOpen(open) || needsHandoff(switchFile, open)) return null
    return { version: ready.version }
  }

  async #install(): Promise<boolean | MaintenanceBlock> {
    const { lock, layout } = this.#deps
    const pending = this.pending()
    if (!pending) return false
    lock.begin('update', pending.version)
    const release = (block: MaintenanceBlock | false) => {
      lock.end()
      return block
    }
    await new Promise((done) => setTimeout(done, this.#deps.settleMs ?? LOCK_SETTLE_MS))
    if (!(await lock.drain())) return release('write')
    const busy = await this.#deps.idle()
    if (busy[0]) return release(busy[0])
    if (!(await this.#deps.verify())) return release('package')
    const command = updateCommand(layout)
    const unit = `${layout.unit}-auto-${(this.#deps.now ?? Date.now)().toString(36)}`
    const started = await this.#deps.run(unit, [...command, 'update', '--scheduled', '--prefix', layout.prefix])
    if (!started.ok) {
      this.#deps.log(started.out)
      return release(false)
    }
    const since = (this.#deps.now ?? Date.now)()
    const watch = setTimeout(() => {
      const open = readSwitch(layout.switchFile)
      if (isOpen(open) || needsHandoff(layout.switchFile, open)) return
      if (!lock.locked || (lock.view?.since ?? 0) > since) return
      lock.end()
      this.abandon('package')
    }, this.#deps.watchMs ?? SPAWN_WATCH_MS)
    watch.unref?.()
    return true
  }

  start() {
    this.maintenance.start()
  }

  stop() {
    this.maintenance.stop()
  }

  reload() {
    this.maintenance.reload()
  }

  abandon(block: MaintenanceBlock) {
    this.maintenance.abandon(block)
  }
}
