import type { SendGrant } from './projects'
import { approvalKey, type ThreadState } from './thread-state'

export interface ApprovalDraft {
  approvalId: string | null
  early: boolean
  held: SendGrant | null
}

export type ComposerMode = 'send' | 'steer' | 'decline' | 'choose' | 'held'

export function initialApprovalDraft(approvalId: string | null, restored = false): ApprovalDraft {
  return { approvalId, early: approvalId !== null && restored, held: null }
}

export type HeldOutcome = 'wait' | 'send' | 'declined' | 'ended'

export function heldOutcome(
  draft: ApprovalDraft,
  approvalId: string | null,
  thread: ThreadState,
  activeTurn: string | null,
): HeldOutcome | null {
  if (!draft.held || draft.approvalId === null || approvalId === draft.approvalId) return null
  const start = thread.index[approvalKey(draft.approvalId)]
  const first = thread.entries[start]
  if (first?.kind !== 'approval' || first.resolution?.decision !== 'accept') return 'declined'
  const turn = first.request.turnId
  if (turn !== thread.runningTurn || turn !== activeTurn) return 'ended'
  for (let i = start + 1; i < thread.entries.length; i++) {
    const entry = thread.entries[i]
    if (entry.kind !== 'approval' || entry.request.turnId !== turn) continue
    if (entry.resolution && entry.resolution.decision !== 'accept') return 'declined'
  }
  return approvalId === null ? 'send' : 'wait'
}

export function draftForGrant(draft: ApprovalDraft, grant: SendGrant | null): ApprovalDraft {
  return draft.held && draft.held !== grant ? { ...draft, held: null } : draft
}

export function approvalChanged(
  draft: ApprovalDraft,
  approvalId: string | null,
  hasText: boolean,
  held: HeldOutcome | null = null,
): ApprovalDraft {
  if (approvalId !== draft.approvalId) {
    return held === 'wait' ? { ...draft, approvalId } : initialApprovalDraft(approvalId, hasText)
  }
  return hasText || (!draft.early && !draft.held) ? draft : initialApprovalDraft(approvalId)
}

export type ApprovalKind = 'approval' | 'question'

export function composerMode(draft: ApprovalDraft, running: boolean, kind: ApprovalKind | null = null): ComposerMode {
  if (draft.approvalId !== null && kind === 'question') return 'decline'
  if (draft.approvalId !== null) return draft.held ? 'held' : draft.early ? 'choose' : 'decline'
  return running ? 'steer' : 'send'
}

export function canSubmit(
  mode: ComposerMode,
  state: { ready: boolean; sending: boolean; hasText: boolean; hasCard: boolean },
) {
  if (state.sending) return false
  if (mode === 'decline') return state.hasText
  if (mode === 'send' || mode === 'steer') return state.ready && (state.hasText || state.hasCard)
  return false
}

export interface PredictionTurn {
  threadId: string
  id: string
  endedAt: number | null
  visible: boolean
}

export const PREDICTION_WINDOW_MS = 15_000

export function nextPrediction(previous: PredictionTurn | null, turn: PredictionTurn, now: number) {
  const same = previous?.threadId === turn.threadId && previous.id === turn.id
  if (!turn.visible) return same && previous.endedAt === null ? previous : null
  if (turn.endedAt === null) return turn
  if (!same || now - turn.endedAt >= PREDICTION_WINDOW_MS) return null
  return previous.endedAt === null ? turn : previous
}
