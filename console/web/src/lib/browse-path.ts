import type { BrowseEntry } from '../../../shared/api'

const BOUNDARY_MARKERS = [' ', '-', '_', '.']

export function isBrowseQuery(value: string) {
  return value === '~' || value.startsWith('/') || value.startsWith('~/')
}

export function restartedPath(value: string) {
  const root = value.lastIndexOf('//')
  const home = Math.max(value.lastIndexOf('/~/'), value.endsWith('/~') ? value.length - 2 : -1)
  if (root < 0 && home < 0) return value
  return value.slice(Math.max(root, home) + 1)
}

export function hasTrailingSeparator(value: string) {
  return value.endsWith('/')
}

export function browseDirectoryPath(value: string) {
  if (value === '~') return '~/'
  if (hasTrailingSeparator(value)) return value
  const index = value.lastIndexOf('/')
  return index < 0 ? value : value.slice(0, index + 1)
}

export function browseLeaf(value: string) {
  if (value === '~') return ''
  return value.slice(value.lastIndexOf('/') + 1)
}

function trimTrailingSeparators(value: string) {
  return value.length > 1 ? value.replace(/\/+$/, '') : value
}

export function parentPath(directory: string, resolvedDir: string | null = null): string | null {
  const trimmed = trimTrailingSeparators(directory)
  if (trimmed === '/' || trimmed === '') return null
  if (trimmed === '~') return resolvedDir && resolvedDir !== '/' ? parentPath(`${resolvedDir}/`) : null
  const index = trimmed.lastIndexOf('/')
  if (index < 0) return null
  return trimmed.slice(0, index + 1)
}

export function appendSegment(value: string, segment: string) {
  return `${browseDirectoryPath(value)}${segment}/`
}

export function withTrailingSeparator(path: string) {
  return hasTrailingSeparator(path) ? path : `${path}/`
}

function lengthPenalty(value: string, query: string) {
  return Math.min(64, Math.max(0, value.length - query.length))
}

function boundaryIndex(value: string, query: string) {
  let best: number | null = null
  for (const marker of BOUNDARY_MARKERS) {
    const index = value.indexOf(`${marker}${query}`)
    if (index !== -1 && (best === null || index + marker.length < best)) best = index + marker.length
  }
  return best
}

function subsequenceScore(value: string, query: string) {
  let queryIndex = 0
  let first = -1
  let previous = -1
  let gaps = 0
  for (let i = 0; i < value.length; i++) {
    if (value[i] !== query[queryIndex]) continue
    if (first === -1) first = i
    if (previous !== -1) gaps += i - previous - 1
    previous = i
    queryIndex++
    if (queryIndex === query.length) {
      const span = i - first + 1 - query.length
      return first * 2 + gaps * 3 + span + lengthPenalty(value, query)
    }
  }
  return null
}

export function matchScore(value: string, query: string): number | null {
  if (!value || !query) return null
  if (value === query) return 0
  const penalty = lengthPenalty(value, query)
  if (value.startsWith(query)) return 1000 + penalty
  const boundary = boundaryIndex(value, query)
  if (boundary !== null) return 2000 + boundary * 2 + penalty
  const includes = value.indexOf(query)
  if (includes !== -1) return 3000 + includes * 2 + penalty
  const fuzzy = subsequenceScore(value, query)
  return fuzzy === null ? null : 4000 + fuzzy
}

export function filterBrowseEntries(entries: readonly BrowseEntry[], query: string) {
  const normalized = query.normalize('NFC').toLowerCase()
  const showHidden = query.startsWith('.')
  const candidates = entries.filter((entry) => showHidden || !entry.name.startsWith('.'))
  if (!normalized) return candidates
  return candidates
    .map((entry) => ({ entry, score: matchScore(entry.name.normalize('NFC').toLowerCase(), normalized) }))
    .filter((match): match is { entry: BrowseEntry; score: number } => match.score !== null)
    .sort((a, b) => a.score - b.score)
    .map((match) => match.entry)
}

export function tabCompletion(entries: readonly BrowseEntry[], query: string) {
  const lower = query.normalize('NFC').toLowerCase()
  const matches = entries.filter((entry) => entry.name.normalize('NFC').toLowerCase().startsWith(lower))
  const [first, ...rest] = matches
  if (!first) return null
  if (rest.length === 0) return { name: first.name, complete: true }
  let prefix = Array.from(first.name)
  for (const entry of rest) {
    const characters = Array.from(entry.name)
    let length = 0
    while (length < prefix.length && prefix[length]?.toLowerCase() === characters[length]?.toLowerCase()) length++
    prefix = prefix.slice(0, length)
  }
  const name = prefix.join('')
  return name.length > query.length ? { name, complete: false } : null
}

export interface BrowseListState {
  listed: boolean
  up: boolean
  filtered: boolean
  entries: number
  insideVideo: boolean
}

export function defaultHighlight(highlighted: number, state: BrowseListState) {
  if (highlighted >= 0) return highlighted
  const emptyDirectory = state.listed && state.up && !state.filtered && state.entries === 0 && !state.insideVideo
  return emptyDirectory ? 0 : -1
}
