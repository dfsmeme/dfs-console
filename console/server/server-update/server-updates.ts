import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { copyOf } from '@dfs/contracts'
import type { UpdateMode, UpdateOutcome, UpdateState } from '@dfs/contracts/desktop'
import { EMPTY_RECORD, readRecord, writeRecord } from '@dfs/updater/check-record'
import { failureText } from '@dfs/updater/errors'
import { fileFetch } from '@dfs/updater/file-fetch'
import { DEFAULT_SERVER_EDITION, serverSource } from '@dfs/updater/server-manifest'
import { Updater } from '@dfs/updater/updater'
import { serverUpdateCopy } from '../copy/server-update.ts'
import { detachedRun } from '../service/detached-run.ts'
import type { UpdatesBridge } from '../updates.ts'
import type { AutoUpdate } from './auto-update.ts'
import { packageKeys, type ServerLayout, updateCommand } from './layout.ts'
import { readSwitch } from './switch-record.ts'
import { cannotResume } from './switch-target.ts'
import type { PrepareReply } from './switcher.ts'

export function createServerUpdater(
  layout: ServerLayout,
  options: { onChange?: (state: UpdateState) => void; onLog?: (line: string) => void; trialDir?: string } = {},
) {
  const keys = packageKeys(layout.packageRoot)
  if (!keys.length) return null
  if (!options.trialDir && layout.edition !== DEFAULT_SERVER_EDITION) return null
  if (options.trialDir) freshTrialRecord(layout.trialCheckFile)
  return new Updater({
    current: layout.release,
    source: serverSource({
      channel: options.trialDir ?? layout.channel,
      trial: Boolean(options.trialDir),
      keys,
      platform: layout.platform,
      arch: layout.arch,
      edition: layout.edition,
    }),
    platform: layout.platform === 'win32' ? 'windows' : layout.platform === 'darwin' ? 'mac' : 'linux',
    install: 'restart',
    mode: null,
    dir: layout.downloads,
    fetch: fileFetch,
    store: options.trialDir ? layout.trialCheckFile : layout.checkFile,
    backups: join(layout.dataDir, 'backups'),
    recovery: '',
    outcome: switchOutcome(layout),
    skip: failedRelease(switchOutcome(layout)),
    onChange: options.onChange ?? (() => {}),
    ...(options.onLog ? { onLog: options.onLog, onStoreError: options.onLog } : {}),
  })
}

export function switchOutcome(layout: ServerLayout) {
  const record = readSwitch(layout.switchFile)
  return record?.step === 'done' || record?.step === 'recovery' ? record.outcome : null
}

export function failedRelease(outcome: UpdateOutcome | null) {
  return outcome && (outcome.kind === 'rolled-back' || outcome.kind === 'kept-new') ? outcome.to : null
}

function freshTrialRecord(file: string) {
  const { seen } = readRecord(file, Date.now())
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  writeRecord(file, { ...EMPTY_RECORD, seen })
}

export async function prepareWith(updater: Updater | null): Promise<PrepareReply> {
  if (!updater) return { release: null, file: null, error: copyOf(serverUpdateCopy).noKeys }
  await updater.check({ manual: true })
  const state = updater.state
  if (state.status === 'ready') return { release: updater.known, file: updater.downloaded, error: null }
  if (state.status === 'none') return { release: null, file: null, error: null }
  const failure = state.check.failure
  return {
    release: updater.known,
    file: null,
    error: state.error ?? (failure ? failureText(failure) : copyOf(serverUpdateCopy).noCheck),
  }
}

export class ServerUpdates implements UpdatesBridge {
  readonly layout: ServerLayout
  readonly updater: Updater | null
  auto: AutoUpdate | null = null
  readonly #log: (line: string) => void

  constructor(layout: ServerLayout, log: (line: string) => void) {
    this.layout = layout
    this.#log = log
    this.updater = createServerUpdater(layout, { onLog: log })
    if (!this.updater) log(this.problem ?? '')
  }

  start() {
    this.updater?.start()
  }

  stop() {
    this.updater?.stop()
  }

  refreshOutcome() {
    const outcome = switchOutcome(this.layout)
    this.updater?.setOutcome(outcome)
    this.updater?.skip(failedRelease(outcome))
  }

  get problem() {
    if (this.updater) return null
    return this.layout.edition === DEFAULT_SERVER_EDITION
      ? copyOf(serverUpdateCopy).noKeys
      : copyOf(serverUpdateCopy).trialOnly
  }

  get update(): UpdateState | null {
    const state = this.updater?.state
    if (!state) return null
    const failed = failedRelease(switchOutcome(this.layout))
    return {
      ...state,
      channel: this.layout.channel,
      confirmOnHost: state.confirm !== null,
      failedBefore: failed !== null && state.release?.version === failed,
      maintenance: this.auto?.maintenance.state() ?? null,
    }
  }

  checkUpdate() {
    void this.updater?.check({ manual: true })
  }

  installUpdate() {
    const { switchFile } = this.layout
    if (cannotResume(this.layout, readSwitch(switchFile))) throw new Error(copyOf(serverUpdateCopy).handoff(switchFile))
    const state = this.update
    if (state?.confirm) throw new Error(copyOf(serverUpdateCopy).confirmOnHost)
    if (state?.failedBefore) throw new Error(copyOf(serverUpdateCopy).failedBefore)
    const command = updateCommand(this.layout)
    const unit = `${this.layout.unit}-update-${Date.now().toString(36)}`
    void detachedRun(this.layout.platform)(unit, [...command, 'update', '--prefix', this.layout.prefix]).then(
      (result) => {
        if (!result.ok) this.#log(result.out)
      },
    )
  }

  prepare() {
    return prepareWith(this.updater)
  }

  setUpdateMode(_mode: UpdateMode) {}

  setMaintenance(patch: { enabled?: boolean; startHour?: number }) {
    this.auto?.maintenance.set(patch)
  }
}
