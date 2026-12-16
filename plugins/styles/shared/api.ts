import type { CollectionName, MainStyleState, StyleBrief, StyleTier, UnansweredUses } from '@dfs/contracts'
import { copyOf, type LocalizedText } from '@dfs/contracts'
import { apiCopy } from './copy/api.ts'
import type { EffectBrief, EffectDraftBrief } from './effects.ts'

export const FILE_KINDS = ['markdown', 'text', 'image', 'video', 'audio', 'font', 'other'] as const
export type FileKind = (typeof FILE_KINDS)[number]

export const EXAMPLE_KINDS = ['image', 'video', 'audio'] as const
export type ExampleKind = (typeof EXAMPLE_KINDS)[number]

export const EXAMPLE_SOURCES = ['materials', 'added'] as const
export type ExampleSource = (typeof EXAMPLE_SOURCES)[number]

export const SECTION_ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/
export const CAPTION_LIMIT = 200
export const MATERIAL_EXAMPLE_KEPT = (): string => copyOf(apiCopy).sourceExample
export const PACKAGE_BYTES_LIMIT = 500_000_000
export const PACKAGE_UNPACKED_LIMIT = 2_000_000_000
export const PACKAGE_ENTRIES_LIMIT = 10_000
export const EXAMPLE_BYTES_LIMIT = 200_000_000
export const TEXT_VIEW_BYTES_LIMIT = 2_000_000
export const EXAMPLE_THUMB_STEP = 160
export const EXAMPLE_THUMB_MAX = 1600
export const EXAMPLE_THUMB_SCALE = 2

export function exampleThumbWidth(wanted: number) {
  const width = Math.ceil(Math.max(wanted, 1) / EXAMPLE_THUMB_STEP) * EXAMPLE_THUMB_STEP
  return Math.min(width, EXAMPLE_THUMB_MAX)
}

export interface StyleExample {
  id: string
  kind: ExampleKind
  source: ExampleSource
  name: string
  size: number
  caption: string
  section: string | null
  counter: boolean
}

export interface MaterialFile {
  path: string
  size: number
  kind: FileKind
}

export interface MaterialChanges {
  added: MaterialFile[]
  removed: MaterialFile[]
  changed: MaterialFile[]
}

export interface StaleSection {
  section: string
  files: string[]
  chapters: string[]
}

export const CURATION_KINDS = ['edit', 'remove', 'add'] as const
export type CurationKind = (typeof CURATION_KINDS)[number]
export const CURATION_CARRIES = ['kept', 'new'] as const
export type CurationCarry = (typeof CURATION_CARRIES)[number]
export const CURATION_REASON_LIMIT = 500
export const CURATION_WRITE_BYTES_LIMIT = 2_000_000
export const CURATION_EDITS_LIMIT = 50
export const CURATION_ENTRY_PATTERN = /^ce_[0-9a-f]{8}$/
export const DRAFT_KINDS = ['import', 'package'] as const
export type DraftKind = (typeof DRAFT_KINDS)[number]

export interface CurationEntry {
  id: string
  kind: CurationKind
  path: string | null
  original: string | null
  reason: string
  carry: CurationCarry | null
  restored?: boolean
}

export interface DroppedEntry {
  kind: CurationKind
  path: string | null
  original: string | null
  reason: string
  why: string | null
}

export const RESTORED_BEFORE = (): string => copyOf(apiCopy).ownerRestored

export interface RestoredFile {
  path: string
  blob: string | null
}

export interface CurationRecord {
  entries: CurationEntry[]
  dropped: DroppedEntry[]
  base: number | null
  restored: RestoredFile[]
}

export interface CurationMention {
  entry: string
  sections: string[]
}

export type CurationResponse =
  | { ok: true; version: number; record: CurationRecord; mentions: CurationMention[]; originals: FileTotals }
  | { ok: false; error: string }

export interface FileTotals {
  files: number
  bytes: number
}

export interface DraftThread {
  id: string
  title: string
  link: string
}

export const CURATION_THREAD_STATES = ['working', 'stopped', 'gone'] as const
export type CurationThreadState = (typeof CURATION_THREAD_STATES)[number]
export type CurationThreadResult = { ok: true; state: CurationThreadState | null } | { ok: false; error: string }

export interface DraftBrief {
  id: string
  kind: DraftKind
  name: string
  cover: boolean
  base: number | null
  source: string
  originals: FileTotals
  createdAt: number
  updatedAt: number
  thread: DraftThread | null
}

export interface CarryNote {
  kind: CurationKind
  path: string | null
  original: string | null
  reason: string
  why: string
}

export interface DraftDetail extends DraftBrief {
  materials: FileTotals
  record: CurationRecord
  usage: string[]
  examples: number
  carried: CarryNote[]
  review: CarryNote[]
  restored: { path: string; changed: boolean }[]
  originalsChange: MaterialChanges | null
}

export type DraftResult = { ok: true; draft: DraftDetail } | { ok: false; error: string }

export interface StylesResponse {
  styles: StyleBrief[]
  drafts: DraftBrief[]
}

export interface StyleDetail extends StyleBrief {
  sections: Record<string, string>
  examples: StyleExample[]
  materials: FileTotals
  originals: FileTotals
  curation: number
  materialsChange: { from: number; to: number } | null
  staleUsage: StaleSection[]
  draft: DraftBrief | null
}

export const AUTHORS = ['owner', 'assistant', 'adopted'] as const
export type Author = (typeof AUTHORS)[number]

export const VERSION_ACTIONS = [
  'start',
  'create',
  'import',
  'copy',
  'edit',
  'package',
  'restore',
  'delete',
  'adopt',
  'curate',
  'recurate',
  'revert',
] as const
export type VersionAction = (typeof VERSION_ACTIONS)[number]

export interface VersionChanges {
  name?: { from: string; to: string }
  brand?: boolean
  cover?: 'added' | 'replaced' | 'removed'
  sections?: string[]
  examples?: { added: string[]; removed: string[]; edited: string[] }
  materials?: { added: number; removed: number; changed: number }
  originals?: { added: number; removed: number; changed: number }
  curation?: boolean
  reverted?: string
}

export interface VersionEntry {
  version: number
  at: number
  by: Author
  action: VersionAction
  source: number | null
  changes: VersionChanges
  name: string
  proposal: ProposalBrief | null
}

export const PROPOSAL_KINDS = ['rule', 'check', 'example', 'counter'] as const
export type ProposalKind = (typeof PROPOSAL_KINDS)[number]
export const PROPOSAL_TEXT_KINDS: readonly ProposalKind[] = ['rule', 'check']
export const PROPOSAL_STATUSES = ['pending', 'adopted', 'rejected'] as const
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number]
export const SOURCE_KINDS = ['message', 'feedback', 'undo', 'check', 'render', 'other'] as const
export type SourceKind = (typeof SOURCE_KINDS)[number]

export const PROPOSAL_TEXT_LIMIT = 2000
export const PROPOSAL_REASON_LIMIT = 500
export const PROPOSAL_SOURCES_LIMIT = 8
export const PROPOSAL_SOURCE_LABEL_LIMIT = 300
export const PROPOSAL_BATCH_LIMIT = 12
export const PROPOSAL_CONFLICT_LIMIT = 300
export const PROPOSAL_CARD_PARAM = 'proposals'
export const PROPOSAL_ID_PATTERN = /^prp_[0-9a-f]{8}$/
export const PROPOSAL_BATCH_PATTERN = /^prb_[0-9a-f]{8}$/

export interface ProposalSource {
  kind: SourceKind
  label: string
  link: string | null
}

export interface ProposalConflict {
  chapter: string
  says: string
}

export interface ProposalBrief {
  id: string
  kind: ProposalKind
  reason: string
  sources: ProposalSource[]
  projectName: string | null
  threadTitle: string | null
}

export interface StyleProposal extends ProposalBrief {
  styleId: string
  styleName: string
  batch: string
  section: string
  find: string | null
  text: string
  tier: StyleTier | null
  sectionTier: StyleTier
  conflict: ProposalConflict | null
  example: { kind: ExampleKind; size: number } | null
  exampleId: string | null
  projectId: string | null
  threadId: string | null
  status: ProposalStatus
  createdAt: number
  decidedAt: number | null
  finalText: string | null
  edited: boolean
  adoptedVersion: number | null
  stale: boolean
  current: string | null
}

export type ProposalsResponse = { ok: true; proposals: StyleProposal[] } | { ok: false; error: string }

export type ProposalResult = { ok: true; proposal: StyleProposal } | { ok: false; error: string }

export interface AdoptBody {
  text?: string
  tier?: StyleTier
}

export interface VersionExample extends StyleExample {
  file: string
}

export interface VersionDetail extends VersionEntry {
  brand: boolean
  cover: boolean
  sections: Record<string, string>
  examples: VersionExample[]
  materials: FileTotals
  originals: FileTotals
  curation: CurationRecord
}

export type HistoryResponse = { ok: true; versions: VersionEntry[] } | { ok: false; error: string }

export type CompareResponse =
  | { ok: true; from: VersionDetail; to: VersionDetail; materials: MaterialChanges; originals: MaterialChanges }
  | { ok: false; error: string }

export interface Stage {
  id: string
  name: LocalizedText
  summary: LocalizedText
  pluginName: LocalizedText
}

export interface StagesResponse {
  stages: Stage[]
  error: string | null
}

export type StyleResult =
  | { ok: true; style: StyleDetail }
  | { ok: false; reason: 'invalid' | 'missing' | 'deleted' | 'curating'; error: string }
  | { ok: false; reason: 'stale'; error: string; current: StyleDetail }

export interface ExampleEdit {
  id: string
  caption: string
  section: string | null
}

export interface UpdateBody {
  name: string
  brand: boolean
  sections: Record<string, string>
  examples: ExampleEdit[]
  version: number
}

export interface NewStyleBody {
  name: string
  brand: boolean
  look: string
}

export interface Skipped {
  path: string
  reason: string
}

export type ImportResult =
  | { ok: true; style: StyleDetail; skipped: Skipped[] }
  | { ok: true; draft: DraftDetail; skipped: Skipped[] }
  | { ok: true; token: string; existing: StyleDetail }
  | { ok: false; error: string }

export interface FolderImportBody {
  path: string
  name?: string
  version?: number
}

export const IMPORT_CHOICES = ['version', 'new'] as const
export type ImportChoice = (typeof IMPORT_CHOICES)[number]

export type PackageResult = { ok: true; draft: DraftDetail; skipped: Skipped[] } | Extract<StyleResult, { ok: false }>

export interface DraftThreadBody {
  threadId: string
  title: string
  link: string
}

export interface RestoreBody {
  to: number
  version: number
}

export type MaterialText = { ok: true; text: string; truncated: boolean } | { ok: false; error: string }

export interface UsingProject {
  id: string
  name: string | null
  dir: string | null
  role: string
}

export interface UsesResponse {
  used: Record<string, UsingProject[]>
  unanswered: UnansweredUses[]
  projectNamesKnown: boolean
}

export interface ItemMarks {
  favorite: boolean
  collections: string[]
}

export interface StyleItem extends StyleBrief, ItemMarks {
  colors: string[]
}

export interface EffectItem extends EffectBrief, ItemMarks {}

export interface LibraryResponse {
  styles: StyleItem[]
  effects: EffectItem[]
  styleDrafts: DraftBrief[]
  effectDrafts: EffectDraftBrief[]
  collections: CollectionName[]
}

export interface DeleteItem {
  id: string
  version: number
}

export interface DeleteItemsResponse {
  deleted: string[]
  kept: { id: string; name: string; error: string }[]
}

export const COVER_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
export type CoverType = (typeof COVER_TYPES)[number]

export type ServerEvent = { type: 'styles'; revision: number } | { type: 'effects'; revision: number }

export type ProjectStyleResponse =
  | { ok: true; state: MainStyleState; project: Pick<UsingProject, 'name' | 'dir'> | null }
  | { ok: false; error: string; project: Pick<UsingProject, 'name' | 'dir'> | null }

export const PLUGIN_API_VERSION = 1
