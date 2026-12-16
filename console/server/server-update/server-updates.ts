import { join } from 'node:path'
import { copyOf } from '@dfs/contracts'
import type { UpdateMode, UpdateOutcome, UpdateState } from '@dfs/contracts/desktop'
import { failureText } from '@dfs/updater/errors'
import { fileFetch } from '@dfs/updater/file-fetch'
import { serverSource } from '@dfs/updater/server-manifest'
import { Updater } from '@dfs/updater/updater'
import { serverUpdateCopy } from '../copy/server-update.ts'
import { systemdRun } from '../service/systemd.ts'
import type { UpdatesBridge } from '../updates.ts'
import type { AutoUpdate } from './auto-update.ts'
import { packageKeys, type ServerLayout } from './layout.ts'
import { readSwitch } from './switch-record.ts'
import type { PrepareReply } from './switcher.ts'

export const SERVER_PLATFORM = 'linux'
export const SERVER_ARCH = 'x64'

export function createServerUpdater(
  layout: ServerLayout,
  options: { onChange?: (state: UpdateState) => void; onLog?: (line: string) => void } = {},
) {
  const keys = packageKeys(layout.packageRoot)
  if (!keys.length) return null
  return new Updater({
    current: layout.release,
    source: serverSource({ channel: layout.channel, keys, platform: SERVER_PLATFORM, arch: SERVER_ARCH }),
    platform: SERVER_PLATFORM,
    install: 'restart',
    mode: null,
    dir: layout.downloads,
    fetch: fileFetch,
    store: layout.checkFile,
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
    if (!this.updater) log(copyOf(serverUpdateCopy).noKeys)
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
    return this.updater ? null : copyOf(serverUpdateCopy).noKeys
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
    const state = this.update
    if (state?.confirm) throw new Error(copyOf(serverUpdateCopy).confirmOnHost)
    if (state?.failedBefore) throw new Error(copyOf(serverUpdateCopy).failedBefore)
    const command = join(this.layout.prefix, 'current', 'bin', 'dfs-console')
    const unit = `${this.layout.unit}-update-${Date.now().toString(36)}`
    void systemdRun(unit, [command, 'update', '--prefix', this.layout.prefix]).then((result) => {
      if (!result.ok) this.#log(result.out)
    })
  }

  prepare() {
    return prepareWith(this.updater)
  }

  setUpdateMode(_mode: UpdateMode) {}

  setMaintenance(patch: { enabled?: boolean; startHour?: number }) {
    this.auto?.maintenance.set(patch)
  }
}
