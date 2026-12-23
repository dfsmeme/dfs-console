import type { TopicBrief, TopicOutline } from '@dfs/contracts'

export const PLUGIN_API_VERSION = 1

export const SECTIONS = ['leads', 'topics', 'research'] as const
export type Section = (typeof SECTIONS)[number]

export const TOPIC_KINDS = ['news', 'tutorial', 'other'] as const
export type TopicKind = (typeof TOPIC_KINDS)[number]

export const TITLE_LIMIT = 200
export const BRIEF_LIMIT = 20_000
export const MATERIAL_TEXT_LIMIT = 12_000
export const NOTE_LIMIT = 500
export const OUTLINES_PER_BATCH = 3
export const SUPPLEMENT_ASSETS_LIMIT = 20

export type LeadState = 'new' | 'confirmed' | 'skipped'
export type LeadVerdict = 'pending' | 'recommended' | 'filtered'

export interface LeadSource {
  id: string
  name: string
  url: string
  at: number
}

export interface Lead {
  id: string
  title: string
  summary: string
  url: string
  publishedAt: number | null
  foundAt: number
  state: LeadState
  verdict: LeadVerdict
  reason: string
  angle: string
  sources: LeadSource[]
  projectId: string | null
}

export interface SourceView {
  id: string
  name: string
  url: string
  enabled: boolean
  preset: boolean
  checkedAt: number | null
  okAt: number | null
  error: string | null
}

export type RunStage = 'collecting' | 'screening'

export interface RunView {
  day: string
  stage: RunStage | null
  startedAt: number
  finishedAt: number | null
  added: number
  repeated: number
  failedSources: number
  screenError: string | null
}

export interface LeadsResponse {
  leads: Lead[]
  sources: SourceView[]
  run: RunView | null
  unscreened: number
}

export interface TopicLead {
  id: string
  title: string
  summary: string
  url: string
  reason: string
  angle: string
  source: string
}

export type Author = 'owner' | 'assistant'

export interface OutlineView {
  id: string
  number: number
  batch: number
  baseNumber: number | null
  by: Author
  at: number
  outline: TopicOutline
}

export type MaterialOrigin = 'research' | 'test' | 'supplement'
export type MaterialState = 'pending' | 'used' | 'dropped'
export type MaterialKind = TopicBrief['materials'][number]['kind']

export interface TestStep {
  action: string
  result: string
  at: number | null
}

export interface TestRecord {
  goal: string
  url: string | null
  app?: string
  conclusion: string
  passed: boolean
  seconds: number
  steps: TestStep[]
}

export interface MaterialView {
  id: string
  revision: number
  origin: MaterialOrigin
  state: MaterialState
  kind: MaterialKind
  text: string
  given: string | null
  source: string | null
  scope: string | null
  url: string | null
  assetId: string | null
  note: string | null
  test: TestRecord | null
  by: Author
  updatedAt: number
}

export interface TopicSummary {
  projectId: string
  projectName: string
  title: string
  outlines: number
  selected: boolean
  materials: number
  updatedAt: number
}

export interface TopicView {
  projectId: string
  projectName: string
  revision: number
  title: string
  brief: string
  kind: TopicKind
  lead: TopicLead | null
  selected: string | null
  outlines: OutlineView[]
  materials: MaterialView[]
  otherMaterials: number
}

export const JOB_KINDS = ['outlines', 'research'] as const
export type JobKind = (typeof JOB_KINDS)[number]

export interface Job {
  kind: JobKind
  threadId: string
  title: string
  link: string
  at: number
}

export interface JobView extends Job {
  state: 'idle' | 'running' | 'waiting' | 'gone' | 'unknown'
}

export interface JobsResponse {
  jobs: JobView[]
}

export interface ProjectOption {
  id: string
  name: string
  taken: boolean
}

export interface NoteFolder {
  dir: string
  name: string
  notes: number | null
}

export interface TopicsResponse {
  topics: TopicSummary[]
  projects: ProjectOption[]
  projectsError: string | null
}

export interface TopicResponse {
  topic: TopicView | null
  projectName: string | null
}

export interface FoldersResponse {
  folders: NoteFolder[]
}

export type Refusal = 'stale' | 'missing' | 'invalid' | 'taken' | 'unselected'

export type WriteResponse<T = TopicView> =
  | { ok: true; value: T }
  | { ok: false; reason: Refusal; error: string; topic?: TopicView | null }

export type ServerEvent = { type: 'leads'; revision: number } | { type: 'topics'; revision: number }

export type TopicOutlineInput = Omit<TopicOutline, 'id'>
