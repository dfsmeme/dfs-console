import type {
  AssetBrief,
  BoardStyle,
  BuildStatus,
  DesignStatus,
  EffectBrief,
  InheritedStyle,
  PanelLine,
  ShownCover,
  StoryboardAuthor,
  StoryboardMaterial,
  StoryboardStyle,
  StyleBrief,
  StyleLayer,
} from '@dfs/contracts'

export const STAGES = { rough: 'rough', design: 'design', animatic: 'animatic' } as const

export interface RefState {
  ref: string
  label: string
  missing: string | null
}

export type MaterialMedia = Pick<AssetBrief, 'kind' | 'mimeType' | 'duration' | 'width' | 'height'>

export interface BuildView {
  status: BuildStatus
  version: number
  at: number
  changes: string[]
  details: string[]
}

export interface DesignView {
  status: DesignStatus
  changes: string[]
  details: string[]
}

export interface StyleView {
  id: string
  name: string | null
  look: string | null
  brand: boolean | null
  deleted: boolean
  cover: boolean
  shownCover: ShownCover
  version: number
  lookExamples: number
  problem: string | null
  curating: boolean
}

export interface ShotView {
  id: string
  number: string
  version: number
  picture: string
  by: StoryboardAuthor
  at: number
  lines: string[]
  motion: string
  transition: string
  hasHtml: boolean
  frame: string
  refs: RefState[]
  versions: number
  build: BuildView | null
  design: DesignView
}

export interface PanelView {
  id: string
  name: string
  version: number
  by: StoryboardAuthor
  at: number
  lines: PanelLine[]
  seconds: number | null
  visual: string
  style: StoryboardStyle
  layers: StyleLayer[]
  materials: (StoryboardMaterial & {
    state: RefState | null
    segmentProblem: string | null
    media: MaterialMedia | null
  })[]
  usedRefs: RefState[]
  notes: string
  refs: RefState[]
  versions: number
  build: BuildView | null
  design: DesignView
  uncovered: string[]
  shots: ShotView[]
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

export interface StoryboardState {
  projectId: string | null
  readOnlyReason: string | null
  revision: number
  version: number
  width: number
  height: number
  style: BoardStyle
  inheritedStyle: InheritedStyle | null
  script: string
  unplaced: string[]
  layers: StyleLayer[]
  styles: Record<string, StyleView>
  panels: PanelView[]
  engine: EngineView
  libraryError: string | null
  owner: OwnerState
}

export type WriteResponse =
  | { ok: true; state: StoryboardState; removed: string[] }
  | { ok: false; conflict: boolean; error: string; target: string | null; state: StoryboardState }

export type ServerEvent = { type: 'changed'; stamp: number }

export interface LibraryReadyResponse {
  ok: boolean
  error: string | null
}

export interface FilesResponse {
  files: string[]
}

export interface StylesResponse {
  ok: boolean
  error: string | null
  styles: StyleBrief[]
}

export interface EffectsResponse {
  ok: boolean
  error: string | null
  effects: EffectBrief[]
}

export type StyleResponse = { ok: true; style: StyleBrief } | { ok: false; error: string }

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

export interface SnapshotRequestBody {
  shot: string
  boxes: SnapshotBox[]
  scale?: number
  format?: 'jpeg' | 'png'
}

export type SnapshotResponse =
  | { ok: true; data: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' }
  | { ok: false; error: string }

export const FRAME_THUMB_STEP = 8
export const FRAME_THUMB_SCALE = 2

export function frameThumbWidth(wanted: number, canvas: number) {
  const width = Math.ceil(Math.max(wanted, 1) / FRAME_THUMB_STEP) * FRAME_THUMB_STEP
  return Math.min(width, Math.max(canvas, FRAME_THUMB_STEP))
}

const ROOT_PX = 16

export const FRAME_CELL_REM = {
  row: [3.5, 7],
  strip: [1.25, 2.25],
  side: [2.75, 5],
} as const

export type FrameCell = keyof typeof FRAME_CELL_REM

export function frameCellRem(cell: FrameCell, width: number, height: number) {
  return FRAME_CELL_REM[cell][width > height ? 1 : 0]
}

export function frameCellThumbWidths(width: number, height: number) {
  const cells = Object.keys(FRAME_CELL_REM) as FrameCell[]
  const widths = cells.map((cell) =>
    frameThumbWidth(frameCellRem(cell, width, height) * ROOT_PX * FRAME_THUMB_SCALE, width),
  )
  return [...new Set(widths)]
}
