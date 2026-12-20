import { copyOf, parens } from '@dfs/contracts'
import type { UpdateConfirm, UpdateConfirmReason, UpdateState } from '@dfs/contracts/desktop'
import type { TrustedKey } from '@dfs/updater/envelope'
import { type ReleaseSource, Updater, type UpdaterOptions } from '@dfs/updater/updater'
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
import { DEFAULT_MODE, readUpdateMode, writeUpdateMode } from './update-settings.ts'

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

export function updateTarget(platform: NodeJS.Platform, appImage?: string) {
  if (platform === 'win32') return { platform: 'windows', kind: 'nsis', install: 'restart' } as const
  if (platform === 'darwin') return { platform: 'mac', kind: 'dmg', install: 'download' } as const
  return {
    platform: 'linux',
    kind: appImage ? 'appimage' : 'deb',
    install: platform === 'linux' && appImage ? 'restart' : 'download',
  } as const
}

export function desktopSource(options: {
  feed: string
  keys: readonly TrustedKey[]
  platform: UpdateState['platform']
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

export interface DesktopUpdaterOptions
  extends Omit<UpdaterOptions, 'source' | 'mode' | 'saveMode' | 'platform' | 'install'> {
  feed: string
  arch: string
  platform: NodeJS.Platform
  appImage?: string
  keys: readonly TrustedKey[]
  settings?: string | null
}

export function desktopUpdater({ feed, arch, platform, appImage, keys, settings, ...rest }: DesktopUpdaterOptions) {
  const target = updateTarget(platform, appImage)
  return new Updater({
    ...rest,
    platform: target.platform,
    install: target.install,
    source: desktopSource({ feed, keys, arch, ...target }),
    mode: target.install === 'restart' ? (settings ? readUpdateMode(settings) : DEFAULT_MODE) : null,
    ...(settings ? { saveMode: (mode) => writeUpdateMode(settings, mode) } : {}),
  })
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
