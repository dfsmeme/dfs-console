import type { ClimbSeverity, ClimbStatus, HostClimbIssue } from '@dfs/contracts'
import { copyOf } from '@dfs/contracts'
import { climbCopy } from './copy/climb.ts'

export const CLIMB_TARGET = 'storyboard'
export const CLIMB_WINDOW = 'climb'
export const CLIMB_PARAM = 'climb'
export const CLIMB_SCOPE_PATH = 'api/climb/scope'
export const CLIMB_CAPTURE_PATH = 'api/climb/capture'
export const CLIMB_WHY_LIMIT = 600
export const CLIMB_ACTION = (): string => copyOf(climbCopy).climb

export interface DraftShot {
  id: string | null
  lines: string[]
  motion: string
  transition: string
}

export interface DraftMaterial {
  id: string | null
  what: string
}

export interface DraftPanel {
  key: string
  from: string[]
  name: string
  lines: string[]
  seconds: number | null
  visual: string
  materials: DraftMaterial[]
  shots: DraftShot[]
  why: string
}

export const ITEM_KINDS = ['change', 'move', 'split', 'merge', 'regroup', 'add', 'remove'] as const
export type ItemKind = (typeof ITEM_KINDS)[number]

export const DECISIONS = ['adopted', 'rejected'] as const
export type Decision = (typeof DECISIONS)[number]

export interface ProposalShotView {
  id: string | null
  number: string
  lines: string[]
  seconds: number | null
  motion: string
  transition: string
  hasKeyframe: boolean
}

export interface ProposalMaterialView {
  id: string | null
  label: string
  missing: boolean
}

export interface ProposalPanelView {
  key: string
  number: number | null
  name: string
  lines: string[]
  seconds: number | null
  fixedSeconds: boolean
  visual: string
  materials: ProposalMaterialView[]
  shots: ProposalShotView[]
}

export interface ItemEdit {
  name?: string
  visual?: string
  seconds?: number | null
  shots?: Record<string, { motion?: string; transition?: string }>
}

export type ItemEdits = Record<string, ItemEdit>

export interface ProposalItemView {
  key: string
  kind: ItemKind
  moved: boolean
  label: string
  originals: ProposalPanelView[]
  gone: string[]
  proposals: ProposalPanelView[]
  why: string[]
  before: HostClimbIssue[]
  after: HostClimbIssue[]
  decision: Decision | null
  decidedRound: number | null
  blocked: string | null
}

export interface ClimbRoundBrief {
  n: number
  counts: Record<ClimbSeverity, number> | null
  failed: number | null
  saved: boolean
}

export interface ClimbBrief {
  id: string
  title: string
  status: ClimbStatus
  link: string
  recommended: number | null
  rounds: ClimbRoundBrief[]
  pending: number
}

export interface ClimbsResponse {
  climbs: ClimbBrief[]
  problem: string | null
}

export interface ClimbProposalsView {
  climb: ClimbBrief
  round: number | null
  items: ProposalItemView[]
  other: HostClimbIssue[]
  checks: string[]
  problem: string | null
}

export type ClimbProposalsResponse = { ok: true; view: ClimbProposalsView } | { ok: false; error: string }
