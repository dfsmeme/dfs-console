import type { EffectBrief, LineTake, ShotLineState, StoryboardAuthor } from '@dfs/contracts'

export const STAGES = { design: 'design', animatic: 'animatic' } as const

export interface RefState {
  ref: string
  label: string
  missing: string | null
}

export type UnreadField = 'lines' | 'seconds' | 'frame' | 'text' | 'range' | 'effect'

export interface UnreadChange {
  field: UnreadField
  before: string | null
  after: string | null
}

export interface UnreadView {
  added: boolean
  known: boolean
  changes: UnreadChange[]
}

export type LineState = ShotLineState

export interface PanelMark {
  id: string
  number: number
  name: string
}

export interface ScriptLineView {
  id: string
  text: string
  panel: string
  take: LineTake | null
}

export interface FrameBlock {
  name: string
  caption: boolean
  x: number
  y: number
  width: number
  height: number
}

export interface RelayBlock {
  name: string
  x: number
  y: number
  width: number
  height: number
}

export type RelayKind = 'linked' | 'unrelayed' | 'apart' | 'unmeasured' | 'noFrame'

export interface SeamRelay {
  kind: RelayKind
  names: string[]
}

export interface ShotView {
  id: string
  number: number
  version: number
  by: StoryboardAuthor
  at: number
  lines: string[]
  seconds: number | null
  voiceSeconds: number | null
  startText?: string | undefined
  panelId?: string | undefined
  fragments: string[]
  estimated: boolean
  panels: string[]
  panelSeconds: number[]
  lineState: LineState | null
  hasHtml: boolean
  frame: string
  refs: RefState[]
  versions: number
  motions: string[]
  blocks: RelayBlock[] | null
  unread: UnreadView | null
}

export interface EffectRef {
  id: string
  name: string | null
  missing: boolean
}

export interface MotionView {
  id: string
  version: number
  by: StoryboardAuthor
  at: number
  from: string
  to: string
  span: { from: number; to: number } | null
  text: string
  effect: EffectRef | null
  versions: number
  unread: UnreadView | null
}

export interface SeamView {
  after: string
  before: string
  motions: string[]
  relay: SeamRelay
}

export interface VideoRepoView {
  dir: string
  engine: 'remotion' | 'hyperframes'
}

export interface EngineView {
  project: VideoRepoView | null
  problem: string | null
}

export interface UndoInfo {
  label: string
}

export interface OwnerState {
  undo: UndoInfo | null
  context: { text: string; summary: string } | null
  through: number
}

export interface ShotListState {
  projectId: string | null
  readOnlyReason: string | null
  storyboardProblem: string | null
  revision: number
  stamp: number
  version: number
  width: number
  height: number
  panels: PanelMark[]
  script: ScriptLineView[]
  emptyPanels: string[]
  uncovered: string[]
  shots: ShotView[]
  motions: MotionView[]
  seams: SeamView[]
  relayProblem: string | null
  engine: EngineView
  libraryError: string | null
  owner: OwnerState
}

export type WriteResponse =
  | { ok: true; state: ShotListState; removed: string[] }
  | { ok: false; conflict: boolean; error: string; target: string | null; state: ShotListState }

export type ServerEvent = { type: 'changed'; stamp: number }

export interface LibraryReadyResponse {
  ok: boolean
  error: string | null
}

export interface FilesResponse {
  files: string[]
}

export interface EffectsResponse {
  ok: boolean
  error: string | null
  effects: EffectBrief[]
}

export interface VersionView {
  version: number
  by: StoryboardAuthor
  at: number
  frame: string | null
  hasHtml: boolean
  text: string | null
}

export interface VersionsResponse {
  versions: VersionView[]
}

export interface SnapshotBox {
  x: number
  y: number
  width: number
  height: number
  label: string
}

export type SnapshotResponse =
  | { ok: true; data: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' }
  | { ok: false; error: string; temporary: boolean }

export const FRAME_THUMB_STEP = 8
export const FRAME_THUMB_SCALE = 2

export function frameThumbWidth(wanted: number, canvas: number) {
  const width = Math.ceil(Math.max(wanted, 1) / FRAME_THUMB_STEP) * FRAME_THUMB_STEP
  return Math.min(width, Math.max(canvas, FRAME_THUMB_STEP))
}

const ROOT_PX = 16

export const THUMB_TIERS = [112, 224, 448, 720] as const

export function tierThumbWidth(shown: number, canvas: number) {
  const wanted = shown * FRAME_THUMB_SCALE
  const tier = THUMB_TIERS.find((width) => width >= wanted) ?? (THUMB_TIERS.at(-1) as number)
  return Math.min(tier, canvas)
}

export const FRAME_CELL_REM = {
  row: [3.5, 10],
  compact: [2, 5],
} as const

export type FrameCell = keyof typeof FRAME_CELL_REM

export function frameCellRem(cell: FrameCell, width: number, height: number) {
  return FRAME_CELL_REM[cell][width > height ? 1 : 0]
}

function cellThumbWidth(cell: FrameCell, width: number, height: number) {
  return tierThumbWidth(frameCellRem(cell, width, height) * ROOT_PX, width)
}

export function frameCellThumbWidths(width: number, height: number) {
  const cells = Object.keys(FRAME_CELL_REM) as FrameCell[]
  return [...new Set(cells.map((cell) => cellThumbWidth(cell, width, height)))]
}

export function rowThumbWidth(width: number, height: number) {
  return cellThumbWidth('row', width, height)
}

export const PLUGIN_API_VERSION = 1
