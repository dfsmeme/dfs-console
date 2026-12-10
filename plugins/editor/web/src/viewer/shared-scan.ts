import type { ObservedElement } from '@/timeline/observed'
import type { PanelSpan } from '@/timeline/panels'
import type { Track } from '@/timeline/tracks'

export interface SharedScan {
  compositionId: string
  fps: number
  durationInFrames: number
  elements: ObservedElement[]
  frame?: { tracks: Track[]; panels: PanelSpan[] }
}

export type ScanMessage =
  | { type: 'ask'; owner: string; composition: string | null; page: string }
  | { type: 'busy'; owner: string; composition: string; page: string }
  | { type: 'scan'; owner: string; scan: SharedScan }

export interface ScanOffer {
  owner: string
  scan: SharedScan | null
  fresh: boolean
  active: boolean
}

export const ASK_TIMEOUT_MS = 1500
export const BUSY_TIMEOUT_MS = 20_000
export const REASK_AFTER_UPDATE_MS = 800

export function settledScan(stats: object | null, firstPass: object | null, scanning: boolean, progress: number) {
  return !scanning && progress >= 1 && stats !== null && firstPass !== null && stats !== firstPass
}

export function scanChannelName(projectId: string) {
  return `dfs-editor-scan:${projectId}`
}

export function ownerKey(owner: string | null) {
  return owner ?? ''
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function isScanMessage(value: unknown): value is ScanMessage {
  if (!isRecord(value) || typeof value.owner !== 'string') return false
  if (value.type === 'ask') return typeof value.page === 'string'
  if (value.type === 'busy') return typeof value.page === 'string' && typeof value.composition === 'string'
  if (value.type !== 'scan' || !isRecord(value.scan)) return false
  return typeof value.scan.compositionId === 'string' && Array.isArray(value.scan.elements)
}

export function answerFor(message: ScanMessage, offer: ScanOffer | null): ScanMessage | null {
  if (message.type !== 'ask' || !offer?.scan || message.owner !== offer.owner) return null
  const { scan } = offer
  if (message.composition !== null && message.composition !== scan.compositionId) return null
  if (offer.fresh) return { type: 'scan', owner: offer.owner, scan }
  return offer.active ? { type: 'busy', owner: offer.owner, composition: scan.compositionId, page: message.page } : null
}

export type SharedState =
  | { status: 'asking'; scan: SharedScan | null }
  | { status: 'waiting'; scan: SharedScan | null }
  | { status: 'shared'; scan: SharedScan }
  | { status: 'none'; scan: null }

export function acceptsScan(state: SharedState, message: ScanMessage, owner: string, composition: string | null) {
  if (message.type !== 'scan' || message.owner !== owner || state.status === 'none') return false
  return composition === null || message.scan.compositionId === composition
}

export function acceptsBusy(state: SharedState, message: ScanMessage, owner: string, page: string) {
  return message.type === 'busy' && message.owner === owner && message.page === page && state.status === 'asking'
}
