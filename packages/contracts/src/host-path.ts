import { CONTRACTS_COPY } from './copy.ts'
import { copyOf } from './i18n.ts'

export type HostPlatform = 'posix' | 'win32'

const DRIVE = /^([A-Za-z]):(?:[\\/]|$)/
const UNC = /^[\\/]{2}([^\\/]+)[\\/]+([^\\/]+)/

export function hostPlatform(): HostPlatform {
  const platform = (globalThis as { process?: { platform?: string } }).process?.platform
  return platform === 'win32' ? 'win32' : 'posix'
}

export function hostSeparator(platform: HostPlatform) {
  return platform === 'win32' ? '\\' : '/'
}

export function isSeparator(char: string | undefined, platform: HostPlatform) {
  return char === '/' || (platform === 'win32' && char === '\\')
}

function lastSeparator(value: string, platform: HostPlatform) {
  return platform === 'win32' ? Math.max(value.lastIndexOf('/'), value.lastIndexOf('\\')) : value.lastIndexOf('/')
}

export function isHomePath(value: string, platform: HostPlatform) {
  return value === '~' || value.startsWith('~/') || (platform === 'win32' && value.startsWith('~\\'))
}

export function isAbsoluteHostPath(value: string, platform: HostPlatform) {
  if (platform === 'posix') return value.startsWith('/')
  return DRIVE.test(value) || UNC.test(value)
}

export function expandHostHome(value: string, home: string, platform: HostPlatform) {
  if (value === '~') return home
  if (isHomePath(value, platform)) return joinHostPath(home, value.slice(2), platform)
  return value
}

function splitRoot(path: string, platform: HostPlatform): { root: string; rest: string } | null {
  if (platform === 'posix') return path.startsWith('/') ? { root: '/', rest: path.slice(1) } : null
  const drive = DRIVE.exec(path)
  if (drive) return { root: `${drive[1]?.toUpperCase()}:\\`, rest: path.slice(2) }
  const unc = UNC.exec(path)
  if (unc) return { root: `\\\\${unc[1]}\\${unc[2]}\\`, rest: path.slice(unc[0].length) }
  return null
}

export function normalizeHostPath(path: string, platform: HostPlatform): string | null {
  const split = splitRoot(path, platform)
  if (!split) return null
  const segments: string[] = []
  for (const segment of split.rest.split(platform === 'win32' ? /[\\/]+/ : /\/+/)) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') segments.pop()
    else segments.push(segment)
  }
  return split.root + segments.join(hostSeparator(platform))
}

export function resolveHostPath(input: string, home: string, platform: HostPlatform): string | null {
  const expanded = expandHostHome(input.trim(), home, platform)
  return isAbsoluteHostPath(expanded, platform) ? normalizeHostPath(expanded, platform) : null
}

export function hostPathRoot(path: string, platform: HostPlatform) {
  return splitRoot(path, platform)?.root ?? null
}

export function isHostRoot(path: string, platform: HostPlatform) {
  const normalized = normalizeHostPath(path, platform)
  return normalized !== null && normalized === hostPathRoot(normalized, platform)
}

export function parentHostPath(path: string, platform: HostPlatform): string | null {
  const normalized = normalizeHostPath(path, platform)
  if (!normalized) return null
  const root = hostPathRoot(normalized, platform) as string
  if (normalized === root) return null
  const index = lastSeparator(normalized, platform)
  return index < root.length ? root : normalized.slice(0, index)
}

export function hostBaseName(path: string, platform: HostPlatform) {
  const normalized = normalizeHostPath(path, platform) ?? path
  if (normalized === hostPathRoot(normalized, platform)) return normalized
  return normalized.slice(lastSeparator(normalized, platform) + 1)
}

export function joinHostPath(dir: string, name: string, platform: HostPlatform) {
  if (!name) return dir
  const sep = hostSeparator(platform)
  const trimmed = name.replace(platform === 'win32' ? /^[\\/]+/ : /^\/+/, '')
  return isSeparator(dir.at(-1), platform) ? `${dir}${trimmed}` : `${dir}${sep}${trimmed}`
}

export function hostPathKey(path: string, platform: HostPlatform) {
  const normalized = normalizeHostPath(path, platform) ?? path
  return platform === 'win32' ? normalized.toLowerCase() : normalized
}

export function sameHostPath(a: string, b: string, platform: HostPlatform) {
  return hostPathKey(a, platform) === hostPathKey(b, platform)
}

export function isInsideHostPath(dir: string, parent: string, platform: HostPlatform) {
  const child = hostPathKey(dir, platform)
  const base = hostPathKey(parent, platform)
  if (child === base) return true
  return child.startsWith(isSeparator(base.at(-1), platform) ? base : base + hostSeparator(platform))
}

export function hasParentSegment(path: string, platform: HostPlatform) {
  return path.split(platform === 'win32' ? /[\\/]/ : '/').includes('..')
}

export function tildeHostPath(path: string, home: string | null, platform: HostPlatform) {
  if (!home || isHostRoot(home, platform)) return path
  if (sameHostPath(path, home, platform)) return '~'
  if (!isInsideHostPath(path, home, platform)) return path
  const rest = (normalizeHostPath(path, platform) as string).slice((normalizeHostPath(home, platform) as string).length)
  return `~${rest}`
}

export function absolutePathHint(platform: HostPlatform) {
  return copyOf(CONTRACTS_COPY).hostPath[platform].hint
}

export function notAbsolutePath(platform: HostPlatform) {
  return copyOf(CONTRACTS_COPY).hostPath[platform].notAbsolute
}

export function isBrowseQuery(value: string, platform: HostPlatform) {
  if (isHomePath(value, platform)) return true
  if (platform === 'posix') return value.startsWith('/')
  return /^[A-Za-z]:([\\/]|$)/.test(value) || value.startsWith('\\\\') || value.startsWith('//')
}

export function hasTrailingSeparator(value: string, platform: HostPlatform) {
  return isSeparator(value.at(-1), platform)
}

export function withTrailingSeparator(path: string, platform: HostPlatform) {
  return hasTrailingSeparator(path, platform) ? path : `${path}${hostSeparator(platform)}`
}

export function browseDirectoryPath(value: string, platform: HostPlatform) {
  if (value === '~') return `~${hostSeparator(platform)}`
  if (platform === 'win32' && /^[A-Za-z]:$/.test(value)) return `${value}\\`
  if (hasTrailingSeparator(value, platform)) return value
  const index = lastSeparator(value, platform)
  return index < 0 ? value : value.slice(0, index + 1)
}

export function browseLeaf(value: string, platform: HostPlatform) {
  if (value === '~') return ''
  if (platform === 'win32' && /^[A-Za-z]:$/.test(value)) return ''
  return value.slice(lastSeparator(value, platform) + 1)
}

export function appendBrowseSegment(value: string, segment: string, platform: HostPlatform) {
  return `${browseDirectoryPath(value, platform)}${segment}${hostSeparator(platform)}`
}

export function parentBrowsePath(directory: string, resolvedDir: string | null, platform: HostPlatform): string | null {
  const trimmed = directory.length > 1 ? directory.replace(platform === 'win32' ? /[\\/]+$/ : /\/+$/, '') : directory
  if (trimmed === '~' || trimmed === '') {
    const parent = resolvedDir ? parentHostPath(resolvedDir, platform) : null
    return parent ? withTrailingSeparator(parent, platform) : null
  }
  if (isHomePath(trimmed, platform)) return trimmed.slice(0, lastSeparator(trimmed, platform) + 1)
  if (!isAbsoluteHostPath(directory, platform)) return null
  const parent = parentHostPath(directory, platform)
  return parent ? withTrailingSeparator(parent, platform) : null
}

export function restartedPath(value: string, platform: HostPlatform) {
  const sep = platform === 'win32' ? '[\\\\/]' : '/'
  const starts: number[] = []
  const root = platform === 'win32' ? new RegExp(`^.+${sep}([A-Za-z]:${sep})`).exec(value) : /^.*\/(\/)/.exec(value)
  if (root) starts.push(root[0].length - (root[1] as string).length)
  const home = new RegExp(`^.*${sep}(~(?:${sep}.*)?)$`).exec(value)
  if (home) starts.push(value.length - (home[1] as string).length)
  return starts.length === 0 ? value : value.slice(Math.max(...starts))
}
