import type {
  AssetBrief,
  BoardStyle,
  EffectBrief,
  InheritedStyle,
  PanelLine,
  ShotTime,
  ShownCover,
  StoryboardAuthor,
  StoryboardMaterial,
  StyleBrief,
  StyleLayer,
} from '@dfs/contracts'

export const STAGES = { rough: 'rough' } as const

export interface RefState {
  ref: string
  label: string
  missing: string | null
}

export type MaterialMedia = Pick<AssetBrief, 'kind' | 'mimeType' | 'duration' | 'width' | 'height'>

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

export type UnreadField = 'name' | 'voice' | 'visual' | 'materials' | 'notes'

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

export interface PanelView {
  id: string
  name: string
  version: number
  by: StoryboardAuthor
  at: number
  lines: PanelLine[]
  visual: string
  materials: (StoryboardMaterial & {
    state: RefState | null
    segmentProblem: string | null
    media: MaterialMedia | null
  })[]
  notes: string
  versions: number
  unread: UnreadView | null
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
  text: string | null
}

export interface VersionsResponse {
  versions: VersionView[]
}

export interface ShotRange {
  id: string
  number: number
  panels: string[]
  voice: string
  time: ShotTime | null
  thumb: string | null
}

export type PanelShotsResponse = { ok: true; shots: ShotRange[] } | { ok: false; error: string }

export const PLUGIN_API_VERSION = 1
