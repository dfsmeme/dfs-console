import { copyOf, parens } from '@dfs/contracts'
import type { UpdateConfirm, UpdateConfirmReason, UpdateState } from '@dfs/contracts/desktop'
import type { Fetch } from '@dfs/updater/download'
import type { SeenManifest, TrustedKey } from '@dfs/updater/envelope'
import { fetchRelease, type ReleaseSource, Updater, type UpdaterOptions } from '@dfs/updater/updater'
import { compareVersions, parseVersion } from '@dfs/updater/version'
import { updatesCopy } from './copy/updates.ts'
import {
  checkManifest,
  latestPageOf,
  MANIFEST_FILE,
  type PackageKind,
  packageFor,
  verifyManifest,
} from './update-manifest.ts'
import { DEFAULT_MODE, readUpdateMode, supportsModes, writeUpdateMode } from './update-settings.ts'

export const CHECKSUM_FILE = 'SHA256SUMS.txt'

export const DEFAULT_UPDATE_FEED = `https://github.com/dfsmeme/dfs-console/releases/latest/download/${MANIFEST_FILE}`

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

export function packageKindOf(platform: NodeJS.Platform, env: Record<string, string | undefined>): PackageKind {
  if (platform === 'win32') return 'nsis'
  if (platform === 'darwin') return 'dmg'
  return env.APPIMAGE ? 'appimage' : 'deb'
}

export function installKindOf(platform: NodeJS.Platform, env: Record<string, string | undefined>) {
  if (platform === 'win32') return 'restart'
  return platform === 'linux' && env.APPIMAGE ? 'restart' : 'download'
}

export function desktopSource(options: {
  feed: string
  keys: readonly TrustedKey[]
  platform: UpdatePlatform
  arch: string
  kind: PackageKind
}): ReleaseSource {
  return {
    feed: options.feed,
    releasesPage: latestPageOf(options.feed),
    read(text, context) {
      const verified = verifyManifest(text, options.keys)
      const manifest = checkManifest(verified, { feed: options.feed, ...context })
      return {
        seen: { sequence: manifest.sequence, digest: verified.digest },
        version: manifest.version,
        notes: manifest.notes,
        url: manifest.releaseUrl,
        publishedAt: manifest.publishedAt,
        migration: manifest.migration?.note || null,
        irreversible: manifest.migration?.irreversible === true,
        manual: manifest.migration?.manual === true,
        permission: manifest.permission || null,
        package: packageFor(manifest, options.platform, options.arch, options.kind),
      }
    },
    newer: (version, current) => (parseVersion(version) ? compareVersions(version, current) > 0 : false),
  }
}

export interface DesktopUpdaterOptions extends Omit<UpdaterOptions, 'source' | 'mode' | 'saveMode'> {
  feed: string
  arch: string
  kind: PackageKind
  keys: readonly TrustedKey[]
  settings?: string | null
}

export function desktopUpdater({ feed, arch, kind, keys, settings, ...rest }: DesktopUpdaterOptions) {
  return new Updater({
    ...rest,
    source: desktopSource({ feed, keys, platform: rest.platform, arch, kind }),
    mode: supportsModes(rest.install, kind) ? (settings ? readUpdateMode(settings) : DEFAULT_MODE) : null,
    ...(settings ? { saveMode: (mode) => writeUpdateMode(settings, mode) } : {}),
  })
}

export async function fetchManifest(options: {
  fetch: Fetch
  feed: string
  keys: readonly TrustedKey[]
  current: string
  seen: SeenManifest | null
  now?: () => number
}) {
  const source = desktopSource({ ...options, platform: 'linux', arch: 'x64', kind: 'appimage' })
  return fetchRelease({ ...options, source })
}

export function updateMenuLabel(state: UpdateState) {
  const label = baseMenuLabel(state)
  if (!state.release?.migration || state.check.attention !== 'migration' || state.confirm) return label
  const version = `v${state.release.version}`
  return label
    ? `${label.replace(/…$/, '')}${copyOf(updatesCopy).migrationTag}…`
    : copyOf(updatesCopy).menuMigration(version)
}

function baseMenuLabel(state: UpdateState) {
  const version = state.release ? `v${state.release.version}` : ''
  if (state.status === 'downloading') {
    const percent = state.progress?.total ? Math.floor((state.progress.received / state.progress.total) * 100) : 0
    return copyOf(updatesCopy).downloading(version, percent)
  }
  if (state.confirm && (state.status === 'ready' || state.status === 'available'))
    return copyOf(updatesCopy).menuConfirm(version)
  if (state.status === 'ready' && state.onQuit) return copyOf(updatesCopy).menuOnQuit(version)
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

export function confirmReasonText(reason: UpdateConfirmReason) {
  const copy = copyOf(updatesCopy)
  if (reason === 'irreversible') return copy.reasonIrreversible
  if (reason === 'manual') return copy.reasonManual
  if (reason === 'permission') return copy.reasonPermission
  return copy.reasonFolder
}

export function confirmLines(confirm: UpdateConfirm) {
  const copy = copyOf(updatesCopy)
  return [
    ...confirm.reasons.map(confirmReasonText),
    ...confirm.notes,
    ...(confirm.backups ? [copy.backupsAt(confirm.backups)] : []),
    ...(confirm.recovery ? [copy.recoveryAt(confirm.recovery)] : []),
  ]
}

export function updateDialog(state: UpdateState, firstOpenNote: string) {
  const release = state.release
  if (!release) return null
  const plain = notesPlainText(release.notes)
  const notes = plain.length > 1500 ? `${plain.slice(0, 1500)}…` : plain
  const lines = [notes || copyOf(updatesCopy).noNotes]
  if (release.migration) lines.unshift(copyOf(updatesCopy).migrationNote(release.migration), '')
  if (state.platform === 'mac') lines.push('', firstOpenNote)
  if (state.status === 'error' && state.error) lines.push('', state.error)
  if (state.confirm) lines.unshift(...confirmLines(state.confirm), '')
  if (state.status === 'ready' && state.confirm) {
    return {
      message: copyOf(updatesCopy).confirmTitle(release.version),
      detail: lines.join('\n'),
      buttons: [copyOf(updatesCopy).confirmInstall, copyOf(updatesCopy).later],
      action: 'install' as const,
    }
  }
  if (state.status === 'ready') {
    return {
      message: state.onQuit
        ? copyOf(updatesCopy).onQuitTitle(release.version, state.current)
        : copyOf(updatesCopy).readyTitle(release.version, state.current),
      detail: lines.join('\n'),
      buttons: [copyOf(updatesCopy).restartUpdate, copyOf(updatesCopy).later],
      action: 'install' as const,
    }
  }
  if (state.status === 'error' && state.retry) {
    return {
      message: copyOf(updatesCopy).availableTitle(release.version, state.current),
      detail: lines.join('\n'),
      buttons: [copyOf(updatesCopy).retryDownload, copyOf(updatesCopy).later],
      action: 'retry' as const,
    }
  }
  return {
    message: copyOf(updatesCopy).availableTitle(release.version, state.current),
    detail: lines.join('\n'),
    buttons: [copyOf(updatesCopy).download, copyOf(updatesCopy).later],
    action: 'open' as const,
  }
}
