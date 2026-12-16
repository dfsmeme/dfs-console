import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { copyOf } from '@dfs/contracts'
import type {
  UpdateConfirm,
  UpdateConfirmReason,
  UpdateMode,
  UpdateOutcome,
  UpdateRelease,
  UpdateState,
} from '@dfs/contracts/desktop'
import {
  afterSuccessAt,
  attentionOf,
  backoffMs,
  blocked,
  type CheckRecord,
  EMPTY_RECORD,
  FIRST_CHECK_DELAY_MS,
  rateLimitUntil,
  readRecord,
  reusable,
  type StoredRelease,
  startupCheckAt,
  writeRecord,
} from './check-record.ts'
import { updaterCopy } from './copy/updater.ts'
import { clearDownloads, downloadVerified, type Fetch, fetchSigned, hostOf, megabytes, verifyFile } from './download.ts'
import { ManifestError, type SeenManifest } from './envelope.ts'
import { CheckFailure, DownloadError, reasonOf, VerifyError } from './errors.ts'

export interface ReleaseSource {
  feed: string
  releasesPage: string
  read(
    text: string,
    context: { current: string; now: number; seen: SeenManifest | null },
  ): StoredRelease & {
    seen: SeenManifest
  }
  newer(version: string, current: string): boolean
}

export async function fetchRelease(options: {
  fetch: Fetch
  source: ReleaseSource
  current: string
  seen: SeenManifest | null
  now?: () => number
}) {
  const now = options.now ?? Date.now
  const text = await fetchSigned({ fetch: options.fetch, feed: options.source.feed, now })
  try {
    return options.source.read(text, { current: options.current, now: now(), seen: options.seen })
  } catch (error) {
    const host = hostOf(options.source.feed)
    if (error instanceof ManifestError) throw new CheckFailure(error.kind, { host, reason: error.message })
    throw new CheckFailure('bad-content', { host, reason: reasonOf(error) })
  }
}

export interface UpdaterOptions {
  current: string
  source: ReleaseSource
  platform: UpdateState['platform']
  install: 'restart' | 'download'
  mode: UpdateMode | null
  saveMode?: (mode: UpdateMode) => string | null
  dir: string
  fetch: Fetch
  store?: string | null
  backups?: string
  recovery?: string
  folderWritable?: () => string | null
  skip?: string | null
  outcome?: UpdateOutcome | null
  now?: () => number
  random?: () => number
  freeBytes?: (dir: string) => number
  downloadRetryMs?: readonly number[]
  onChange: (state: UpdateState) => void
  onStoreError?: (message: string) => void
  onLog?: (message: string) => void
}

const MAX_TIMER_MS = 2 ** 31 - 1

export const DOWNLOAD_RETRY_MS = [60_000, 5 * 60_000, 15 * 60_000]

export function confirmOf(
  release: Pick<StoredRelease, 'migration' | 'irreversible' | 'manual' | 'permission'> | null,
  folder: string | null,
  where: { backups: string; recovery: string },
): UpdateConfirm | null {
  if (!release) return null
  const reasons: UpdateConfirmReason[] = []
  const notes: string[] = []
  if (release.irreversible) reasons.push('irreversible')
  if (release.manual) reasons.push('manual')
  if ((release.irreversible || release.manual) && release.migration) notes.push(release.migration)
  if (release.permission) {
    reasons.push('permission')
    notes.push(release.permission)
  }
  if (folder) {
    reasons.push('folder')
    notes.push(copyOf(updaterCopy).folderLocked(folder))
  }
  return reasons.length ? { reasons, notes, backups: where.backups, recovery: where.recovery } : null
}

export class Updater {
  readonly #options: UpdaterOptions
  readonly #now: () => number
  readonly #random: () => number
  #record: CheckRecord
  #state: UpdateState
  #downloaded: string | null = null
  #running: Promise<void> | null = null
  #timer: ReturnType<typeof setTimeout> | null = null
  #retryTimer: ReturnType<typeof setTimeout> | null = null
  #retries = 0
  #started = false
  #skip: string | null

  constructor(options: UpdaterOptions) {
    this.#options = options
    this.#now = options.now ?? Date.now
    this.#random = options.random ?? Math.random
    this.#skip = options.skip ?? null
    this.#record = options.store ? readRecord(options.store, this.#now()) : { ...EMPTY_RECORD }
    const known = this.#record.release
    const newer = known ? options.source.newer(known.version, options.current) : false
    if (!newer) this.#record.release = null
    this.#state = {
      current: options.current,
      mode: options.mode,
      confirm: null,
      outcome: options.outcome ?? null,
      platform: options.platform,
      install: options.install,
      status: newer ? 'available' : this.#record.lastSuccessAt ? 'none' : 'idle',
      check: this.#checkState(),
      release: newer && known ? releaseInfo(known) : null,
      progress: null,
      error: null,
      retry: false,
      onQuit: false,
      maintenance: null,
    }
    this.#state.confirm = this.#confirm()
    this.#state.check = this.#checkState()
  }

  get state() {
    return this.#state
  }

  get known() {
    return this.#record.release
  }

  get downloaded() {
    return this.#state.status === 'ready' ? this.#downloaded : null
  }

  get mode() {
    return this.#state.mode
  }

  setMode(mode: UpdateMode) {
    if (this.#state.mode === null || this.#state.mode === mode) return
    const error = this.#options.saveMode?.(mode) ?? null
    if (error) this.#options.onStoreError?.(error)
    this.#set({ mode })
    const known = this.#record.release
    if (mode !== 'check' && known && this.#state.status === 'available' && !this.#running) this.#startFetch(known)
  }

  setOutcome(outcome: UpdateOutcome | null) {
    this.#set({ outcome })
  }

  skip(version: string | null) {
    this.#skip = version
    this.#set({})
  }

  installsOnQuit() {
    const state = this.#state
    return (
      state.mode === 'auto' &&
      state.status === 'ready' &&
      this.#downloaded !== null &&
      !this.#confirm() &&
      state.release !== null &&
      state.release.version !== this.#skip
    )
  }

  pendingInstall() {
    const known = this.#record.release
    const asset = known?.package
    if (!known || !asset || this.#state.mode !== 'auto' || this.#options.install !== 'restart') return null
    if (known.version === this.#skip || this.#confirm()) return null
    const file = join(this.#options.dir, asset.name)
    return existsSync(file) ? { version: known.version, file } : null
  }

  async prepareLaunchInstall() {
    const pending = this.pendingInstall()
    const asset = this.#record.release?.package
    if (!pending || !asset) return false
    try {
      await verifyFile(pending.file, asset)
    } catch (error) {
      rmSync(pending.file, { force: true })
      if (error instanceof VerifyError) this.#options.onLog?.(error.detail)
      return false
    }
    this.#downloaded = pending.file
    this.#set({ status: 'ready', progress: null, error: null, retry: false })
    return true
  }

  async verifyDownloaded() {
    const file = this.downloaded
    const asset = this.#record.release?.package
    if (!file || !asset) return null
    try {
      await verifyFile(file, asset)
      return file
    } catch (error) {
      rmSync(file, { force: true })
      this.#downloaded = null
      if (error instanceof VerifyError) this.#options.onLog?.(error.detail)
      this.#set({ status: 'error', progress: null, error: reasonOf(error), retry: true })
      return null
    }
  }

  start() {
    if (this.#started) return
    this.#started = true
    this.#record.nextCheckAt = startupCheckAt(this.#record, this.#now(), this.#random)
    this.#set({ check: this.#checkState() })
    const known = this.#record.release
    if (known && this.#fetches()) {
      this.#running = new Promise<void>((resolveWait) => setTimeout(resolveWait, FIRST_CHECK_DELAY_MS))
        .then(() => this.#fetchPackage(known))
        .finally(() => {
          this.#running = null
        })
    }
    this.#arm()
  }

  stop() {
    if (this.#timer) clearTimeout(this.#timer)
    if (this.#retryTimer) clearTimeout(this.#retryTimer)
    this.#timer = null
    this.#retryTimer = null
    this.#started = false
  }

  #fetches() {
    return this.#options.install === 'restart' && this.#state.mode !== 'check'
  }

  #confirm() {
    const known = this.#record.release
    if (!known || this.#options.install !== 'restart') return null
    return confirmOf(known, this.#options.folderWritable?.() ?? null, {
      backups: this.#options.backups ?? '',
      recovery: this.#options.recovery ?? '',
    })
  }

  #checkState(): UpdateState['check'] {
    const now = this.#now()
    const record = this.#record
    const attention = attentionOf(record, now)
    const confirm = this.#state?.confirm ?? null
    return {
      lastSuccessAt: record.lastSuccessAt,
      lastAttemptAt: record.lastAttemptAt,
      failures: record.failures,
      failure: record.failure,
      nextCheckAt: record.nextCheckAt,
      blockedUntil: blocked(record, now) ? record.blockedUntil : null,
      attention:
        attention ??
        (confirm?.reasons.some((item) => item === 'permission' || item === 'folder') ? 'permission' : null),
      releasesPage: this.#options.source.releasesPage,
    }
  }

  #set(patch: Partial<UpdateState>) {
    this.#state = { ...this.#state, ...patch }
    this.#state.onQuit = this.installsOnQuit()
    this.#options.onChange(this.#state)
  }

  #save() {
    if (!this.#options.store) return
    const error = writeRecord(this.#options.store, this.#record)
    if (error) this.#options.onStoreError?.(error)
  }

  #arm() {
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = null
    if (!this.#started) return
    const due = Math.max(this.#record.nextCheckAt ?? 0, this.#record.blockedUntil ?? 0)
    const delay = Math.min(Math.max(0, due - this.#now()), MAX_TIMER_MS)
    this.#timer = setTimeout(() => {
      this.#timer = null
      void this.check()
    }, delay)
    this.#timer.unref?.()
  }

  #startFetch(release: StoredRelease, force = false) {
    this.#running = this.#fetchPackage(release, force).finally(() => {
      this.#running = null
    })
    return this.#running
  }

  check(options: { manual?: boolean } = {}) {
    if (this.#running) return this.#running
    const now = this.#now()
    const record = this.#record
    const known = record.release
    if (options.manual && known && this.#options.install === 'restart') {
      if (this.#state.retry && reusable(record, now)) return this.#startFetch(known, true)
      if (this.#state.status === 'available' && this.#state.mode === 'check') return this.#startFetch(known, true)
    }
    if (blocked(record, now)) {
      this.#set({ check: this.#checkState() })
      if (!options.manual) this.#arm()
      return Promise.resolve()
    }
    if (options.manual) {
      if (reusable(record, now)) {
        this.#set({ check: this.#checkState() })
        return Promise.resolve()
      }
    } else if (record.nextCheckAt !== null && now < record.nextCheckAt) {
      this.#arm()
      return Promise.resolve()
    }
    if (this.#state.status === 'ready' && known?.version !== this.#skip) {
      record.nextCheckAt = afterSuccessAt(now, this.#random)
      this.#save()
      this.#set({ check: this.#checkState() })
      this.#arm()
      return Promise.resolve()
    }
    this.#running = this.#check().finally(() => {
      this.#running = null
      this.#arm()
    })
    return this.#running
  }

  async #check() {
    const record = this.#record
    const before = this.#state.status
    const started = this.#now()
    record.lastAttemptAt = started
    record.firstCheckAt ??= started
    this.#save()
    this.#set({ status: 'checking', check: this.#checkState() })
    let release: StoredRelease
    try {
      const options = this.#options
      const { seen, ...found } = await fetchRelease({
        fetch: options.fetch,
        source: options.source,
        current: options.current,
        seen: record.seen,
        now: this.#now,
      })
      record.seen = seen
      release = found
    } catch (error) {
      const now = this.#now()
      const failure =
        error instanceof CheckFailure
          ? error
          : new CheckFailure('unreachable', { host: hostOf(this.#options.source.feed), reason: reasonOf(error) })
      record.failures += 1
      record.failure = failure.failure(now)
      record.nextCheckAt = now + backoffMs(record.failures, this.#random)
      if (failure.kind === 'rate-limited') {
        record.blockedUntil = rateLimitUntil(failure.waitUntil, now)
        record.nextCheckAt = Math.max(record.nextCheckAt, record.blockedUntil)
      }
      this.#save()
      this.#set({ status: before === 'checking' ? 'idle' : before, check: this.#checkState() })
      return
    }
    const now = this.#now()
    record.lastSuccessAt = now
    record.failures = 0
    record.failure = null
    record.blockedUntil = null
    record.nextCheckAt = afterSuccessAt(now, this.#random)
    const newer = this.#options.source.newer(release.version, this.#options.current)
    record.release = newer ? release : null
    this.#save()
    if (!newer) {
      if (this.#options.install === 'restart') clearDownloads(this.#options.dir)
      this.#set({ status: 'none', release: null, error: null, confirm: null })
      this.#set({ check: this.#checkState() })
      return
    }
    this.#set({ status: 'available', release: releaseInfo(release), error: null, confirm: this.#confirm() })
    this.#set({ check: this.#checkState() })
    if (this.#fetches()) await this.#fetchPackage(release)
  }

  #scheduleRetry(release: StoredRelease) {
    if (this.#retryTimer) clearTimeout(this.#retryTimer)
    this.#retryTimer = null
    const delay = (this.#options.downloadRetryMs ?? DOWNLOAD_RETRY_MS)[this.#retries]
    if (delay === undefined || !this.#started) return
    this.#retries += 1
    this.#retryTimer = setTimeout(() => {
      this.#retryTimer = null
      if (this.#running || this.#record.release?.version !== release.version) return
      void this.#startFetch(release)
    }, delay)
    this.#retryTimer.unref?.()
  }

  async #fetchPackage(release: StoredRelease, force = false) {
    if (this.#options.install !== 'restart' || (!force && !this.#fetches())) return
    const asset = release.package
    if (!asset) {
      this.#set({ status: 'error', error: copyOf(updaterCopy).noPackage(`v${release.version}`), retry: false })
      return
    }
    try {
      this.#set({ status: 'downloading', progress: { received: 0, total: asset.size }, error: null, retry: false })
      let last = 0
      this.#downloaded = await downloadVerified({
        fetch: this.#options.fetch,
        asset,
        version: release.version,
        dir: this.#options.dir,
        ...(this.#options.freeBytes ? { freeBytes: this.#options.freeBytes } : {}),
        onProgress: (received, total) => {
          if (received - last < 1024 * 1024 && received < total) return
          last = received
          this.#set({ progress: { received, total } })
        },
        onResume: (offset, total) =>
          this.#options.onLog?.(copyOf(updaterCopy).resumed(megabytes(offset), megabytes(total))),
      })
      this.#retries = 0
      this.#set({ status: 'ready', progress: null, confirm: this.#confirm() })
    } catch (error) {
      if (error instanceof VerifyError) this.#options.onLog?.(error.detail)
      this.#set({ status: 'error', progress: null, error: reasonOf(error), retry: true })
      if (error instanceof DownloadError && error.resumable) this.#scheduleRetry(release)
    }
  }
}

function releaseInfo(release: StoredRelease): UpdateRelease {
  return {
    version: release.version,
    notes: release.notes,
    url: release.url,
    publishedAt: release.publishedAt,
    migration: release.migration,
  }
}
