import type { MADE_INPUT_ROLES, MADE_KINDS, VideoPlatform } from '@dfs/contracts'

export type VisualKind = (typeof MADE_KINDS)[number]
export type VisualRole = (typeof MADE_INPUT_ROLES)[number]

export const VISUAL_ACTIVE = ['submitting', 'running', 'saving'] as const
export const VISUAL_ENDED = ['rejected', 'replaced', 'done', 'failed', 'cancelled', 'dropped'] as const

export type VisualState = 'pending' | (typeof VISUAL_ACTIVE)[number] | (typeof VISUAL_ENDED)[number]

export function visualActive(state: VisualState) {
  return (VISUAL_ACTIVE as readonly VisualState[]).includes(state)
}

export function visualEnded(state: VisualState) {
  return (VISUAL_ENDED as readonly VisualState[]).includes(state)
}

export interface VisualFile {
  role: VisualRole
  assetId: string
  hash: string
  name: string
  seconds: number | null
}

export type VisualCancel = 'asked' | 'accepted'

export interface VisualJob {
  id: string
  state: VisualState
  kind: VisualKind
  panelId: string
  materialId: string
  what: string
  purpose: string
  prompt: string
  seconds: number | null
  aspect: string | null
  platform: VideoPlatform
  model: string
  files: VisualFile[]
  progress: 'queued' | 'making' | null
  ahead: number | null
  cancel: VisualCancel | null
  assetId: string | null
  linked: boolean
  at: number
}

export interface VisualView extends VisualJob {
  problem: string | null
  canCancel: boolean
  test: boolean
  leftover: boolean
}

export interface VisualsResponse {
  jobs: VisualView[]
}

export const VISUAL_ACTIONS = ['approve', 'reject', 'cancel', 'dismiss'] as const

export type VisualAction = (typeof VISUAL_ACTIONS)[number]
