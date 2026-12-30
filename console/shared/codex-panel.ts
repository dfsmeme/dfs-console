import type { ComposeRef, EditLayer, Engine } from '@dfs/contracts'

export const PANEL_TOOLS = {
  projects: 'panel_projects',
  access: 'panel_access',
  bind: 'panel_bind',
  create: 'panel_create',
  view: 'panel_view',
  change: 'panel_change',
  image: 'panel_image',
  media: 'panel_media',
  page: 'panel_page',
  fetch: 'panel_fetch',
  part: 'panel_part',
  events: 'panel_events',
  refs: 'panel_refs',
} as const

export const PAGE_PLUGINS = ['assets', 'styles', 'topics', 'storyboard', 'shotlist'] as const
export type PagePlugin = (typeof PAGE_PLUGINS)[number]

export const PANEL_DATA_VIEWS = ['timeline', 'renders'] as const
export type PanelDataView = (typeof PANEL_DATA_VIEWS)[number]

export const PANEL_VIEWS = [...PAGE_PLUGINS, ...PANEL_DATA_VIEWS] as const
export type PanelView = (typeof PANEL_VIEWS)[number]

export const PROJECT_VIEWS: readonly PanelView[] = ['storyboard', 'shotlist', 'timeline', 'renders']

export const PANEL_SCOPES = ['read', 'edit', 'render'] as const
export type PanelScope = (typeof PANEL_SCOPES)[number]

export const PANEL_MEDIA_CHUNK = 1024 * 1024
export const PANEL_MEDIA_LIMIT = 160 * 1024 * 1024
export const PAGE_BODY_PART = 512 * 1024
export const PAGE_BODY_PARTS = 256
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

export interface PanelBinding {
  project: string | null
  origin: 'chosen' | 'none' | 'gone' | 'opened' | 'fork' | 'folder' | null
  near: string[]
}

export interface PanelProjects {
  projects: PanelProject[]
  bound: PanelBinding
  created?: string
  own: boolean
  thread: string | null
  grants: boolean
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
  timeline: TimelineView
  renders: RendersView
}

export type PanelData<V extends PanelDataView = PanelDataView> = { stamp: string; data: PanelViews[V] | null }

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
  | { action: 'timeline'; revision: string; put: LayerPut[]; remove: string[] }
  | { action: 'rough-cut'; captions: boolean }
  | { action: 'render'; name: string; quality: RenderChoice }
  | { action: 'cancel-render' }

export type PanelReply = { ok: true; revision?: string } | { ok: false; conflict: boolean; error: string }

export interface PageSource {
  stamp: string
  script: string | null
  style: string | null
}

export interface PageAnswer {
  status: number
  headers: Record<string, string>
  body: string
}

export interface PageEvents {
  channel: string | null
  messages: string[]
}

export interface PageRef extends ComposeRef {
  name: string
  number?: number
  version?: number
}

export const PANEL_PAGE_DIR = 'codex'
export const PANEL_PAGE_CONFIG = 'config'

export interface PanelPageConfig {
  frameOrigin: string | null
  ready: string
  tools: { connect: string; link: string; browser: string; start: string }
}
