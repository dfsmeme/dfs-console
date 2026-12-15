import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statfsSync,
} from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { colon, copyOf, parens } from '@dfs/contracts'
import type { UpdateFailure, UpdateFailureKind, UpdateRelease, UpdateState } from '@dfs/contracts/desktop'
import { powerShellArgs, windowsPowerShell } from '@dfs/contracts/process'
import { updatesCopy } from './copy/updates.ts'
import {
  afterSuccessAt,
  attentionOf,
  backoffMs,
  blocked,
  type CheckRecord,
  EMPTY_RECORD,
  FIRST_CHECK_DELAY_MS,
  rateLimitOf,
  rateLimitUntil,
  readRecord,
  releasesPageOf,
  reusable,
  startupCheckAt,
  writeRecord,
} from './update-check.ts'

export const CHECKSUM_FILE = 'SHA256SUMS.txt'

export const DEFAULT_UPDATE_FEED = 'https://api.github.com/repos/dfsmeme/dfs-console/releases/latest'

const REQUEST_TIMEOUT_MS = 30_000

const DOWNLOAD_IDLE_MS = 60_000

const SPACE_MARGIN = 64 * 1024 * 1024

export const REQUEST_HEADERS: Record<string, string> = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'dfs-console-updater',
}

export interface ReleaseAsset {
  name: string
  url: string
  size: number
}

export interface FeedRelease extends UpdateRelease {
  assets: ReleaseAsset[]
}

export type Fetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>

export class UpdateError extends Error {}

export class CheckFailure extends UpdateError {
  readonly kind: UpdateFailureKind
  readonly status: number | null
  readonly host: string
  readonly reason: string | null
  readonly waitUntil: number | null

  constructor(
    kind: UpdateFailureKind,
    details: { status?: number | null; host: string; reason?: string | null; waitUntil?: number | null },
  ) {
    super(
      failureText({ kind, at: 0, status: details.status ?? null, host: details.host, reason: details.reason ?? null }),
    )
    this.kind = kind
    this.status = details.status ?? null
    this.host = details.host
    this.reason = details.reason ?? null
    this.waitUntil = details.waitUntil ?? null
  }

  failure(at: number): UpdateFailure {
    return { kind: this.kind, at, status: this.status, host: this.host, reason: this.reason }
  }
}

export function failureText(failure: UpdateFailure) {
  const copy = copyOf(updatesCopy)
  if (failure.kind === 'denied') return copy.failDenied(failure.host, failure.status)
  if (failure.kind === 'rate-limited') return copy.failRateLimited(failure.host, failure.status)
  if (failure.kind === 'not-found') return copy.failNotFound(failure.host)
  if (failure.kind === 'unreachable') return copy.failUnreachable(failure.host, failure.reason)
  if (failure.kind === 'bad-status') return copy.failStatus(failure.host, failure.status)
  return copy.failContent(failure.reason)
}

export function feedAllowed(feed: string) {
  let url: URL
  try {
    url = new URL(feed)
  } catch {
    return false
  }
  if (url.protocol === 'https:') return true
  return url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost')
}

export function parseVersion(text: string) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(text.trim())
  if (!match) return null
  return { parts: [Number(match[1]), Number(match[2]), Number(match[3])], pre: match[4] ?? null }
}

export function compareVersions(a: string, b: string) {
  const left = parseVersion(a)
  const right = parseVersion(b)
  if (!left || !right) throw new UpdateError(copyOf(updatesCopy).badVersion(left ? b : a))
  for (let i = 0; i < 3; i++) {
    const diff = (left.parts[i] ?? 0) - (right.parts[i] ?? 0)
    if (diff) return Math.sign(diff)
  }
  if (left.pre === right.pre) return 0
  if (!left.pre) return 1
  if (!right.pre) return -1
  return left.pre < right.pre ? -1 : 1
}

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

export function parseFeed(value: unknown): FeedRelease {
  const release = value as Record<string, unknown> | null
  const tag = text(release?.tag_name)
  const parsed = parseVersion(tag)
  if (!release || !parsed) throw new UpdateError(copyOf(updatesCopy).notRelease)
  const assets = Array.isArray(release.assets) ? release.assets : []
  return {
    version: tag.replace(/^v/, ''),
    notes: text(release.body).trim(),
    url: text(release.html_url),
    publishedAt: text(release.published_at) || null,
    assets: assets.flatMap((asset) => {
      const item = asset as Record<string, unknown>
      const name = text(item.name)
      const url = text(item.browser_download_url)
      return name && url ? [{ name, url, size: typeof item.size === 'number' ? item.size : 0 }] : []
    }),
  }
}

const ARCH_NAMES: Record<string, string[]> = {
  x64: ['x86_64', 'x64', 'amd64'],
  arm64: ['arm64', 'aarch64', 'arm_aarch64'],
}

export function appImageAsset(release: FeedRelease, arch: string) {
  const names = ARCH_NAMES[arch] ?? [arch]
  return release.assets.find((asset) => names.some((name) => asset.name.endsWith(`-release-${name}.AppImage`))) ?? null
}

export function windowsInstallerAsset(release: FeedRelease, arch: string) {
  const names = ARCH_NAMES[arch] ?? [arch]
  return release.assets.find((asset) => names.some((name) => asset.name.endsWith(`-release-${name}.exe`))) ?? null
}

export type UpdatePlatform = UpdateState['platform']

export function updatePlatformOf(platform: NodeJS.Platform): UpdatePlatform {
  if (platform === 'darwin') return 'mac'
  return platform === 'win32' ? 'windows' : 'linux'
}

export function parseChecksums(content: string) {
  const sums = new Map<string, string>()
  for (const line of content.split('\n')) {
    const match = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line)
    if (match?.[1] && match[2]) sums.set(match[2], match[1].toLowerCase())
  }
  return sums
}

export function installKindOf(platform: NodeJS.Platform, env: Record<string, string | undefined>) {
  if (platform === 'win32') return 'restart'
  return platform === 'linux' && env.APPIMAGE ? 'restart' : 'download'
}

function megabytes(bytes: number) {
  return `${Math.ceil(bytes / 1024 / 1024)} MB`
}

function reason(error: unknown) {
  const cause = (error as { cause?: { code?: string; message?: string } } | null)?.cause
  if (cause?.code) return `${cause.code}${cause.message ? `${colon()}${cause.message}` : ''}`
  return error instanceof Error ? error.message : String(error)
}

async function request(fetchImpl: Fetch, url: string, what: string) {
  let res: Response
  try {
    res = await fetchImpl(url, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
  } catch (error) {
    throw new UpdateError(copyOf(updatesCopy).cantReach(what, new URL(url).host, reason(error)))
  }
  if (!res.ok) throw new UpdateError(copyOf(updatesCopy).badStatus(what, new URL(url).host, res.status))
  return res
}

export async function fetchLatest(fetchImpl: Fetch, feed: string, now: () => number = Date.now) {
  const host = new URL(feed).host
  let res: Response
  try {
    res = await fetchImpl(feed, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
  } catch (error) {
    throw new CheckFailure('unreachable', { host, reason: reason(error) })
  }
  if (!res.ok) {
    let body = ''
    if (res.status === 403 || res.status === 429) body = await res.text().catch(() => '')
    const limit = rateLimitOf(res.status, res.headers, body, now())
    if (limit.limited) throw new CheckFailure('rate-limited', { host, status: res.status, waitUntil: limit.until })
    if (res.status === 403) throw new CheckFailure('denied', { host, status: 403 })
    if (res.status === 404) throw new CheckFailure('not-found', { host, status: 404 })
    throw new CheckFailure('bad-status', { host, status: res.status })
  }
  let body: unknown
  try {
    body = await res.json()
  } catch {
    throw new CheckFailure('bad-content', { host, reason: copyOf(updatesCopy).notJson })
  }
  try {
    return parseFeed(body)
  } catch (error) {
    throw new CheckFailure('bad-content', { host, reason: error instanceof Error ? error.message : String(error) })
  }
}

export async function expectedChecksum(fetchImpl: Fetch, release: FeedRelease, asset: ReleaseAsset) {
  const file = release.assets.find((candidate) => candidate.name === CHECKSUM_FILE)
  if (!file) throw new UpdateError(copyOf(updatesCopy).noChecksumFile(CHECKSUM_FILE))
  const res = await request(fetchImpl, file.url, copyOf(updatesCopy).checksumDownload)
  const sum = parseChecksums(await res.text()).get(asset.name)
  if (!sum) throw new UpdateError(copyOf(updatesCopy).noChecksum(asset.name))
  return sum
}

export function freeBytesOf(dir: string) {
  const stats = statfsSync(dir)
  return stats.bavail * stats.bsize
}

async function sha256Of(file: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

export async function downloadVerified(options: {
  fetch: Fetch
  asset: ReleaseAsset
  sha256: string
  dir: string
  freeBytes?: (dir: string) => number
  onProgress?: (received: number, total: number) => void
}) {
  const { asset, dir } = options
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const target = join(dir, asset.name)
  if (existsSync(target)) {
    if ((await sha256Of(target)) === options.sha256) return target
    rmSync(target, { force: true })
  }
  for (const name of readdirSync(dir)) if (name !== asset.name) rmSync(join(dir, name), { force: true })
  const free = (options.freeBytes ?? freeBytesOf)(dir)
  if (asset.size && free < asset.size + SPACE_MARGIN)
    throw new UpdateError(copyOf(updatesCopy).noSpace(megabytes(asset.size), dir, megabytes(free)))
  const controller = new AbortController()
  let idle = setTimeout(() => controller.abort(), DOWNLOAD_IDLE_MS)
  const partial = `${target}.part`
  const hash = createHash('sha256')
  let received = 0
  try {
    let res: Response
    try {
      res = await options.fetch(asset.url, { headers: REQUEST_HEADERS, signal: controller.signal })
    } catch (error) {
      throw new UpdateError(copyOf(updatesCopy).downloadUnreachable(new URL(asset.url).host, reason(error)))
    }
    if (!res.ok || !res.body)
      throw new UpdateError(copyOf(updatesCopy).downloadStatus(new URL(asset.url).host, res.status))
    const total = Number(res.headers.get('content-length')) || asset.size
    const out = createWriteStream(partial, { mode: 0o600 })
    const written = new Promise<void>((resolveWrite, rejectWrite) => {
      out.on('finish', resolveWrite)
      out.on('error', rejectWrite)
    })
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        clearTimeout(idle)
        idle = setTimeout(() => controller.abort(), DOWNLOAD_IDLE_MS)
        hash.update(chunk)
        received += chunk.byteLength
        if (!out.write(chunk)) await new Promise<void>((resolveDrain) => out.once('drain', () => resolveDrain()))
        options.onProgress?.(received, total)
      }
      out.end()
      await written
    } catch (error) {
      out.destroy()
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'ENOSPC') throw new UpdateError(copyOf(updatesCopy).diskFull(dir, megabytes(received)))
      if (error instanceof UpdateError) throw error
      throw new UpdateError(copyOf(updatesCopy).downloadBroke(megabytes(received), reason(error)))
    }
  } catch (error) {
    rmSync(partial, { force: true })
    throw error
  } finally {
    clearTimeout(idle)
  }
  const actual = hash.digest('hex')
  if (actual !== options.sha256) {
    rmSync(partial, { force: true })
    throw new UpdateError(
      copyOf(updatesCopy).checksumMismatch(asset.name, actual.slice(0, 12), options.sha256.slice(0, 12)),
    )
  }
  renameSync(partial, target)
  return target
}

export function replacementTarget(appImage: string, current: string, assetName: string) {
  return basename(appImage).includes(current) ? join(dirname(appImage), assetName) : appImage
}

export function applyAppImage(options: { appImage: string; current: string; downloaded: string }) {
  const target = replacementTarget(options.appImage, options.current, basename(options.downloaded))
  const staging = `${target}.update`
  try {
    copyFileSync(options.downloaded, staging)
    chmodSync(staging, 0o755)
    renameSync(staging, target)
  } catch (error) {
    rmSync(staging, { force: true })
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS')
      throw new UpdateError(copyOf(updatesCopy).noPermission(dirname(target)))
    if (code === 'ENOSPC') throw new UpdateError(copyOf(updatesCopy).noRoom(dirname(target)))
    throw new UpdateError(copyOf(updatesCopy).swapFailed(reason(error)))
  }
  if (target !== options.appImage) rmSync(options.appImage, { force: true })
  rmSync(options.downloaded, { force: true })
  return target
}

export const WINDOWS_INSTALLER_ARGS = ['/S', '--updated', '--force-run']

export const UPDATE_FAILED_FLAG = '--update-failed'

function powerShellString(value: string) {
  return `'${value.replaceAll("'", "''")}'`
}

export function windowsInstallScript(installer: string, app: string) {
  const args = WINDOWS_INSTALLER_ARGS.map(powerShellString).join(',')
  return [
    `$installer=${powerShellString(installer)}`,
    `$app=${powerShellString(app)}`,
    'try{$p=Start-Process -FilePath $installer -ArgumentList ' +
      args +
      ' -Wait -PassThru;$code=$p.ExitCode}catch{$code=-1}',
    `if($code -ne 0){Start-Process -FilePath $app -ArgumentList ('${UPDATE_FAILED_FLAG}='+$code)}`,
  ].join(';')
}

export function windowsInstallCommand(options: {
  installer: string
  app: string
  env?: Record<string, string | undefined>
}) {
  return {
    file: windowsPowerShell(options.env),
    args: powerShellArgs(windowsInstallScript(options.installer, options.app)),
  }
}

export function updateFailedCode(argv: readonly string[]) {
  const flag = argv.find((arg) => arg === UPDATE_FAILED_FLAG || arg.startsWith(`${UPDATE_FAILED_FLAG}=`))
  if (!flag) return null
  return flag.slice(UPDATE_FAILED_FLAG.length + 1) || '?'
}

export function clearDownloads(dir: string, keep: string | null = null) {
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return
  }
  for (const name of names) if (name !== keep) rmSync(join(dir, name), { force: true, recursive: true })
}

export interface UpdaterOptions {
  current: string
  feed: string
  platform: UpdatePlatform
  arch: string
  install: 'restart' | 'download'
  dir: string
  fetch: Fetch
  store?: string | null
  now?: () => number
  random?: () => number
  freeBytes?: (dir: string) => number
  onChange: (state: UpdateState) => void
  onStoreError?: (message: string) => void
}

const MAX_TIMER_MS = 2 ** 31 - 1

export class Updater {
  readonly #options: UpdaterOptions
  readonly #now: () => number
  readonly #random: () => number
  #record: CheckRecord
  #state: UpdateState
  #downloaded: string | null = null
  #running: Promise<void> | null = null
  #timer: ReturnType<typeof setTimeout> | null = null
  #started = false

  constructor(options: UpdaterOptions) {
    this.#options = options
    this.#now = options.now ?? Date.now
    this.#random = options.random ?? Math.random
    this.#record = options.store ? readRecord(options.store, this.#now()) : { ...EMPTY_RECORD }
    const known = this.#record.release
    const newer = known && parseVersion(known.version) ? compareVersions(known.version, options.current) > 0 : false
    if (!newer) this.#record.release = null
    this.#state = {
      current: options.current,
      platform: options.platform,
      install: options.install,
      status: newer ? 'available' : this.#record.lastSuccessAt ? 'none' : 'idle',
      check: this.#checkState(),
      release: newer && known ? releaseInfo(known) : null,
      progress: null,
      error: null,
    }
  }

  get state() {
    return this.#state
  }

  get downloaded() {
    return this.#state.status === 'ready' ? this.#downloaded : null
  }

  start() {
    if (this.#started) return
    this.#started = true
    this.#record.nextCheckAt = startupCheckAt(this.#record, this.#now(), this.#random)
    this.#set({ check: this.#checkState() })
    const known = this.#record.release
    if (known && this.#options.install === 'restart') {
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
    this.#timer = null
    this.#started = false
  }

  #checkState(): UpdateState['check'] {
    const now = this.#now()
    const record = this.#record
    return {
      lastSuccessAt: record.lastSuccessAt,
      lastAttemptAt: record.lastAttemptAt,
      failures: record.failures,
      failure: record.failure,
      nextCheckAt: record.nextCheckAt,
      blockedUntil: blocked(record, now) ? record.blockedUntil : null,
      attention: attentionOf(record, now),
      releasesPage: releasesPageOf(this.#options.feed),
    }
  }

  #set(patch: Partial<UpdateState>) {
    this.#state = { ...this.#state, ...patch }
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

  check(options: { manual?: boolean } = {}) {
    if (this.#running) return this.#running
    const now = this.#now()
    const record = this.#record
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
    if (this.#state.status === 'ready') {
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
    let release: FeedRelease
    try {
      release = await fetchLatest(this.#options.fetch, this.#options.feed, this.#now)
    } catch (error) {
      const now = this.#now()
      const failure =
        error instanceof CheckFailure
          ? error
          : new CheckFailure('unreachable', { host: new URL(this.#options.feed).host, reason: reason(error) })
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
    const newer = compareVersions(release.version, this.#options.current) > 0
    record.release = newer ? release : null
    this.#save()
    if (!newer) {
      if (this.#options.platform === 'windows') clearDownloads(this.#options.dir)
      this.#set({ status: 'none', release: null, error: null, check: this.#checkState() })
      return
    }
    this.#set({ status: 'available', release: releaseInfo(release), error: null, check: this.#checkState() })
    await this.#fetchPackage(release)
  }

  async #fetchPackage(release: FeedRelease) {
    if (this.#options.install !== 'restart') return
    const windows = this.#options.platform === 'windows'
    const asset = windows
      ? windowsInstallerAsset(release, this.#options.arch)
      : appImageAsset(release, this.#options.arch)
    if (!asset) {
      this.#set({
        status: 'error',
        error: windows
          ? copyOf(updatesCopy).noWindowsInstaller(release.version)
          : copyOf(updatesCopy).noAppImage(release.version),
      })
      return
    }
    try {
      const sha256 = await expectedChecksum(this.#options.fetch, release, asset)
      this.#set({ status: 'downloading', progress: { received: 0, total: asset.size } })
      let last = 0
      this.#downloaded = await downloadVerified({
        fetch: this.#options.fetch,
        asset,
        sha256,
        dir: this.#options.dir,
        ...(this.#options.freeBytes ? { freeBytes: this.#options.freeBytes } : {}),
        onProgress: (received, total) => {
          if (received - last < 1024 * 1024 && received < total) return
          last = received
          this.#set({ progress: { received, total } })
        },
      })
      this.#set({ status: 'ready', progress: null })
    } catch (error) {
      this.#set({ status: 'error', progress: null, error: reason(error) })
    }
  }
}

function releaseInfo(release: FeedRelease): UpdateRelease {
  return { version: release.version, notes: release.notes, url: release.url, publishedAt: release.publishedAt }
}

export function updateMenuLabel(state: UpdateState) {
  const version = state.release ? `v${state.release.version}` : ''
  if (state.status === 'downloading') {
    const percent = state.progress?.total ? Math.floor((state.progress.received / state.progress.total) * 100) : 0
    return copyOf(updatesCopy).downloading(version, percent)
  }
  if (state.status === 'ready') return copyOf(updatesCopy).menuRestart(version)
  if (state.status === 'available' && state.install === 'download') return copyOf(updatesCopy).menuDownload(version)
  if (state.status === 'error' && state.release) return copyOf(updatesCopy).menuRetry(version)
  if (state.check.attention === 'failing') return copyOf(updatesCopy).menuFailing
  return null
}

export function notesPlainText(markdown: string) {
  return markdown
    .replace(/<\/?[A-Za-z][^>]*>/g, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\((\S+?)(?:\s+"[^"]*")?\)/g, `$1${parens('$2')}`)
    .replace(/^([ \t]*)[-*+][ \t]+\[[ xX]\][ \t]+/gm, '$1• ')
    .replace(/^([ \t]*)[-*+][ \t]+/gm, '$1• ')
    .replace(/^#{1,6}[ \t]+(.*?)[ \t]*#*[ \t]*$/gm, '$1')
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/(\*\*|__|`)/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function updateDialog(state: UpdateState, firstOpenNote: string) {
  const release = state.release
  if (!release) return null
  const plain = notesPlainText(release.notes)
  const notes = plain.length > 1500 ? `${plain.slice(0, 1500)}…` : plain
  const lines = [notes || copyOf(updatesCopy).noNotes]
  if (state.platform === 'mac') lines.push('', firstOpenNote)
  if (state.status === 'error' && state.error) lines.push('', state.error)
  if (state.status === 'ready') {
    return {
      message: copyOf(updatesCopy).readyTitle(release.version, state.current),
      detail: lines.join('\n'),
      buttons: [copyOf(updatesCopy).restartUpdate, copyOf(updatesCopy).later],
      action: 'install' as const,
    }
  }
  return {
    message: copyOf(updatesCopy).availableTitle(release.version, state.current),
    detail: lines.join('\n'),
    buttons: [copyOf(updatesCopy).download, copyOf(updatesCopy).later],
    action: 'open' as const,
  }
}
