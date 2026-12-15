import {
  bothOf,
  copyOf,
  EDITOR_PLUGIN_ID,
  type LocalizedText,
  listSeparator,
  type ViewOpenRequest,
} from '@dfs/contracts'
import type { MediaBarMark } from '@/components/media-bar'
import { FILE_PARAM } from '@/solo/jump'
import type { SourceRange } from '@/solo/solo'
import { rangeMarks, type UsedRange, usedMarkLabel, usedSpanText } from '@/solo/solo'
import { loopsText } from '@/timeline/actions'
import { fileRangeOf, type PathOf } from '@/timeline/references'
import { referenceKey, type TimelineItem, type Track } from '@/timeline/tracks'
import { matchUse } from '@/timeline/use-key'
import type { MediaInfo, MediaProject, MediaRoot } from '../../../shared/api'
import { mediaKindOfPath } from '../../../shared/media-files'
import { viewerCopy } from '../copy/viewer/viewer'

export const VIEWER_WINDOW = 'viewer'
export const VIEWER_PATH = 'viewer'
export const USE_PARAM = 'use'
export const AT_PARAM = 'at'
export const PARAM_VALUE_LIMIT = 1000
export const NOT_EMBEDDED_VIEWER = (): string => copyOf(viewerCopy).needConsole
export const NOT_EMBEDDED_JUMP = (): string => copyOf(viewerCopy).jumpNeedConsole

export type ViewerKind = 'video' | 'audio' | 'image' | 'other'

export const VIEWER_KIND_LABELS: Record<ViewerKind, LocalizedText> = {
  video: bothOf(viewerCopy, 'video'),
  audio: bothOf(viewerCopy, 'audio'),
  image: bothOf(viewerCopy, 'image'),
  other: bothOf(viewerCopy, 'file'),
}

export const VIEWER_ICONS: Record<ViewerKind, string> = {
  video: 'file-play',
  audio: 'file-volume',
  image: 'file-image',
  other: 'file-search',
}

export function kindOfPath(path: string): ViewerKind {
  return mediaKindOfPath(path) ?? 'other'
}

export interface ViewerFile {
  repoPath: string
  publicPath: string | null
  repoFile: boolean
}

export function viewerFileOf(project: MediaProject, repoPath: string): ViewerFile {
  const prefix = project.publicDir ? `${project.publicDir}/` : ''
  const publicPath =
    repoPath.startsWith(prefix) && repoPath.length > prefix.length ? repoPath.slice(prefix.length) : null
  return { repoPath, publicPath, repoFile: publicPath === null && kindOfPath(repoPath) !== 'other' }
}

export function mediaTarget(file: ViewerFile): { path: string; root: MediaRoot } | null {
  if (file.publicPath) return { path: file.publicPath, root: 'public' }
  return file.repoFile ? { path: file.repoPath, root: 'repo' } : null
}

export function fileKindOf(publicPath: string, item: TimelineItem): ViewerKind {
  const byName = kindOfPath(publicPath)
  if (byName !== 'other') return byName
  if (item.kind === 'image') return 'image'
  return item.kind === 'video' || item.sound ? 'video' : 'audio'
}

export function fileNameOf(path: string) {
  const parts = path.split('/').filter(Boolean)
  return parts[parts.length - 1] ?? path
}

export function isViewerPath(pathname: string, base: string) {
  const prefix = base.endsWith('/') ? base : `${base}/`
  return pathname === `${prefix}${VIEWER_PATH}` || pathname === `${prefix}${VIEWER_PATH}/`
}

export interface ViewerParams {
  file: string | null
  use: string | null
  at: number | null
}

export function viewerParamsOf(params: Readonly<Record<string, string>>): ViewerParams {
  const at = params[AT_PARAM] === undefined ? Number.NaN : Number(params[AT_PARAM])
  return {
    file: params[FILE_PARAM] || null,
    use: params[USE_PARAM] || null,
    at: Number.isFinite(at) && at >= 0 ? at : null,
  }
}

export function viewerParamsOfSearch(search: string) {
  return viewerParamsOf(Object.fromEntries(new URLSearchParams(search)))
}

export function withoutOneShotParams(search: string) {
  const params = new URLSearchParams(search)
  for (const name of [USE_PARAM, AT_PARAM]) params.delete(name)
  const text = params.toString()
  return text ? `?${text}` : ''
}

export interface FileUse {
  key: string
  item: TimelineItem
  blocks: TimelineItem[]
  from: number
  to: number
  ranges: UsedRange[]
  loops: number | null
  group: string | null
  selectable: boolean
}

export const FILE_GONE = (): string => copyOf(viewerCopy).fileGone

export type InfoKind = 'loading' | 'ready' | 'missing' | 'outside' | 'failed'

export type InfoState =
  | { kind: 'loading' }
  | { kind: 'ready'; info: MediaInfo }
  | { kind: 'missing' }
  | { kind: 'outside' }
  | { kind: 'failed'; error: string }

export function infoKeyOf(target: { path: string; root: MediaRoot }, version: number | string | null) {
  return `${target.root}:${target.path}@${version ?? ''}`
}

export function currentInfo(
  state: { key: string; value: InfoState } | null,
  target: { path: string; root: MediaRoot },
  version: number | string | null,
): InfoState {
  if (!state) return { kind: 'loading' }
  if (state.key === infoKeyOf(target, version)) return state.value
  return state.value.kind === 'missing' && state.key.startsWith(`${target.root}:${target.path}@`)
    ? state.value
    : { kind: 'loading' }
}

export function mediaHold(info: InfoKind) {
  if (info === 'loading') return copyOf(viewerCopy).readingInfo
  return info === 'missing' ? FILE_GONE() : null
}

export function originalBlockedText(asset: { originalPlayable: boolean; ext: string }) {
  if (asset.originalPlayable) return null
  return copyOf(viewerCopy).originalBlocked(asset.ext)
}

export interface ImageZoom {
  label: string
  hint: string | null
  switchesToOriginal: boolean
}

export function imageZoomOf(source: {
  originalBlocked: string | null
  canToggle: boolean
  original: boolean
}): ImageZoom {
  if (source.originalBlocked) {
    return {
      label: copyOf(viewerCopy).compressedFull,
      hint: source.originalBlocked,
      switchesToOriginal: false,
    }
  }
  if (source.canToggle && !source.original) {
    return { label: copyOf(viewerCopy).originalSize, hint: null, switchesToOriginal: true }
  }
  return { label: copyOf(viewerCopy).originalSize, hint: null, switchesToOriginal: false }
}

export type UseChannel = string

export function channelOfUse(use: Pick<FileUse, 'blocks'>): UseChannel {
  const picture = use.blocks.some((block) => block.kind !== 'audio')
  const sound = use.blocks.some((block) => block.kind === 'audio')
  if (picture && sound) return copyOf(viewerCopy).both
  return sound ? copyOf(viewerCopy).sound : copyOf(viewerCopy).picture
}

export function usedRangeText(use: FileUse, kind: ViewerKind, fps: number) {
  if (kind === 'image') return null
  if (!use.ranges.length) return use.group ? null : copyOf(viewerCopy).unknown
  const text = use.ranges.map((range) => usedSpanText(range, fps)).join(listSeparator())
  return use.loops ? copyOf(viewerCopy).loops(text, loopsText(use.loops)) : text
}

function itemsOf(tracks: readonly Track[]) {
  return tracks.flatMap((track) => track.items)
}

function byStart(a: FileUse, b: FileUse) {
  return a.from - b.from || a.to - b.to || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
}

function preferred(current: TimelineItem, next: TimelineItem) {
  if (current.kind !== next.kind) return next.kind === 'video' ? next : current
  return current.sound && !next.sound ? next : current
}

interface Place {
  item: TimelineItem
  blocks: TimelineItem[]
}

function dedupe(items: readonly TimelineItem[]): Place[] {
  const places = new Map<string, Place>()
  for (const item of items) {
    const id = referenceKey(item)
    const place = places.get(id)
    if (place) {
      place.item = preferred(place.item, item)
      place.blocks.push(item)
    } else places.set(id, { item, blocks: [item] })
  }
  return [...places.values()]
}

export function usesOfFile(
  tracks: readonly Track[],
  publicPath: string,
  pathOf: PathOf,
  srcOfElement: (key: string) => string | null = () => null,
): FileUse[] {
  const items = itemsOf(tracks)
  const direct = dedupe(items.filter((item) => item.kind !== 'sequence' && pathOf(item.src) === publicPath))
  const uses: FileUse[] = direct.map(({ item, blocks }) => {
    const range = item.kind === 'image' ? null : fileRangeOf(item)
    return {
      key: referenceKey(item),
      item,
      blocks,
      from: item.from,
      to: item.to,
      ranges: range ? [range] : [],
      loops: item.loops,
      group: null,
      selectable: true,
    }
  })
  for (const item of items) {
    if (item.kind !== 'image' || item.src !== null || item.elements.length < 2) continue
    if (!item.elements.some((key) => pathOf(srcOfElement(key)) === publicPath)) continue
    uses.push({
      key: item.key,
      item,
      blocks: [item],
      from: item.from,
      to: item.to,
      ranges: [],
      loops: null,
      group: item.label,
      selectable: false,
    })
  }
  return uses.sort(byStart)
}

export function highlightedUses(uses: readonly FileUse[], use: string | null) {
  const blocks = uses.flatMap((entry) =>
    entry.blocks.map((block) => ({ key: block.key, from: block.from, sound: block.sound, entry })),
  )
  const matched = use ? matchUse(blocks, use) : null
  return matched ? [matched.entry] : []
}

export function startOfUses(uses: readonly FileUse[]) {
  const starts = uses.flatMap((use) => use.ranges.map((range) => range.from))
  return starts.length ? Math.min(...starts) : null
}

export interface UseMarkRange extends SourceRange {
  highlighted: boolean
  key: string
  label: string
}

export function markRanges(uses: readonly FileUse[], highlighted: ReadonlySet<string>, fps: number): UseMarkRange[] {
  const marks = uses.flatMap((use) =>
    use.ranges.map((range) => ({
      from: range.from,
      to: range.to,
      highlighted: highlighted.has(use.key),
      key: use.key,
      label: usedMarkLabel(range, fps),
    })),
  )
  return marks.sort((a, b) => Number(a.highlighted) - Number(b.highlighted) || a.from - b.from)
}

export function barMarks(marks: readonly UseMarkRange[], duration: number | null): MediaBarMark[] {
  return marks.flatMap((mark) =>
    rangeMarks([mark], duration).map((bar) => ({
      ...bar,
      key: `${mark.key}-${mark.from}`,
      highlighted: mark.highlighted,
      label: mark.label,
    })),
  )
}

export function loopRangeOf(use: FileUse): SourceRange | null {
  if (!use.ranges.length) return null
  const from = Math.min(...use.ranges.map((range) => range.from))
  const to = Math.max(...use.ranges.map((range) => range.to))
  return to - from > 0 ? { from, to } : null
}

function boundedParam(value: string | null) {
  return value && value.length <= PARAM_VALUE_LIMIT ? value : null
}

export function viewerOpenRequest(
  repoPath: string,
  kind: ViewerKind,
  options: { use?: string | null; at?: number | null } = {},
): ViewOpenRequest['params'] {
  const params: Record<string, string> = { [FILE_PARAM]: repoPath }
  const use = boundedParam(options.use ?? null)
  if (use) params[USE_PARAM] = use
  if (options.at !== null && options.at !== undefined && Number.isFinite(options.at) && options.at >= 0)
    params[AT_PARAM] = String(Math.round(options.at * 1000) / 1000)
  return {
    plugin: EDITOR_PLUGIN_ID,
    window: VIEWER_WINDOW,
    params,
    title: fileNameOf(repoPath).slice(0, 200),
    icon: VIEWER_ICONS[kind],
  }
}

export function editorJumpRequest(repoPath: string, use: FileUse): ViewOpenRequest['params'] {
  const params: Record<string, string> = { [FILE_PARAM]: repoPath }
  const key = boundedParam(use.key)
  if (key) params[USE_PARAM] = key
  return { plugin: EDITOR_PLUGIN_ID, params }
}

export function lostFocusText(use: string | null, highlighted: number, ready: boolean) {
  if (!ready || highlighted > 0) return null
  if (use) return copyOf(viewerCopy).positionGone
  return null
}
