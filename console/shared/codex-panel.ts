import type { EditLayer, Engine, PanelLine, StoryboardMaterial } from '@dfs/contracts'

export const PANEL_TOOLS = {
  projects: 'panel_projects',
  access: 'panel_access',
  view: 'panel_view',
  change: 'panel_change',
  image: 'panel_image',
  media: 'panel_media',
} as const

export const PANEL_VIEWS = ['storyboard', 'assets', 'timeline', 'renders'] as const
export type PanelView = (typeof PANEL_VIEWS)[number]

export const PANEL_SCOPES = ['read', 'edit', 'render'] as const
export type PanelScope = (typeof PANEL_SCOPES)[number]

export const PANEL_ASSETS_PAGE = 40
export const PANEL_MEDIA_CHUNK = 1024 * 1024
export const PANEL_MEDIA_LIMIT = 160 * 1024 * 1024
export const RENDER_CHOICES = ['draft', 'standard', 'high'] as const
export type RenderChoice = (typeof RENDER_CHOICES)[number]

export interface PanelProjectAccess {
  scope: PanelScope
  library: boolean
}

export interface PanelProject {
  id: string
  name: string
  access: PanelProjectAccess | null
}

export interface PanelProjects {
  projects: PanelProject[]
  thread: string | null
  grants: boolean
}

export interface BoardMaterial extends StoryboardMaterial {
  state: { label: string; missing: string | null } | null
  media: { kind: string; duration: number | null } | null
}

export interface BoardPanel {
  id: string
  name: string
  version: number
  by: string
  at: number
  lines: PanelLine[]
  visual: string
  notes: string
  materials: BoardMaterial[]
}

export interface BoardView {
  revision: number
  readOnlyReason: string | null
  panels: BoardPanel[]
  undo: string | null
}

export interface PanelAsset {
  id: string
  name: string
  media: 'video' | 'audio' | 'image' | 'other'
  duration: number | null
  width: number | null
  height: number | null
  size: number
  playable: boolean
  picture: boolean
  used: boolean
}

export interface AssetsView {
  assets: PanelAsset[]
  total: number
}

export interface TimelineView {
  engine: Engine | null
  problem: string | null
  revision: string | null
  video: { width: number; height: number; fps: number; duration: number } | null
  layers: EditLayer[]
}

export interface PanelRender {
  id: string
  round: number
  name: string
  result: string
  at: number
  playable: boolean
  assetId: string | null
  failure: string | null
  duration: number | null
  width: number | null
  height: number | null
  size: number | null
}

export interface RendersView {
  active: {
    id: string
    round: number
    name: string
    phase: string
    percent: number | null
    etaMs: number | null
    startedAt: number
  } | null
  records: PanelRender[]
  defaultName: string
  ready: boolean
  problem: string | null
}

export interface PanelViews {
  storyboard: BoardView
  assets: AssetsView
  timeline: TimelineView
  renders: RendersView
}

export type PanelData<V extends PanelView = PanelView> = { stamp: string; data: PanelViews[V] | null }

export type PanelImageSource = 'asset' | 'frame' | 'still' | 'render'
export type PanelMediaSource = 'asset' | 'render'

export interface PanelImage {
  mimeType: string
  data: string
}

export interface PanelMedia extends PanelImage {
  size: number
}

export interface LayerPut {
  layer: EditLayer
  index?: number
}

export type PanelChange =
  | { action: 'storyboard'; ops: Record<string, unknown>[]; label: string }
  | { action: 'undo-storyboard' }
  | { action: 'timeline'; revision: string; put: LayerPut[]; remove: string[] }
  | { action: 'rough-cut'; captions: boolean }
  | { action: 'add-asset'; asset: string }
  | { action: 'render'; name: string; quality: RenderChoice }
  | { action: 'cancel-render' }

export type PanelReply = { ok: true; revision?: string } | { ok: false; conflict: boolean; error: string }

export const PANEL_PAGE_DIR = 'codex'
export const PANEL_PAGE_CONFIG = 'config'

export interface PanelPageConfig {
  frameOrigin: string | null
  ready: string
  tools: { connect: string; link: string; browser: string; start: string }
}
