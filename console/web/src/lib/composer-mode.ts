import type { ApprovalDecision } from '../../../shared/api'
import type { SendGrant } from './projects'

export interface ApprovalDraft {
  approvalId: string | null
  early: boolean
  held: SendGrant | null
}

export type ComposerMode = 'send' | 'steer' | 'decline' | 'choose' | 'held'

export function initialApprovalDraft(approvalId: string | null, restored = false): ApprovalDraft {
  return { approvalId, early: approvalId !== null && restored, held: null }
}

export type ApprovalOutcome = ApprovalDecision | 'expired' | null

export type HeldOutcome = 'wait' | 'send' | 'declined' | 'ended'

export function heldOutcome(
  draft: ApprovalDraft,
  approvalId: string | null,
  running: boolean,
  outcome: ApprovalOutcome,
): HeldOutcome | null {
  if (!draft.held || draft.approvalId === null || approvalId === draft.approvalId) return null
  if (outcome !== 'accept') return 'declined'
  if (approvalId !== null) return 'wait'
  return running ? 'send' : 'ended'
}

export function draftForGrant(draft: ApprovalDraft, grant: SendGrant | null): ApprovalDraft {
  return draft.held && draft.held !== grant ? { ...draft, held: null } : draft
}

export function approvalChanged(
  draft: ApprovalDraft,
  approvalId: string | null,
  hasText: boolean,
  outcome: ApprovalOutcome = null,
): ApprovalDraft {
  if (approvalId === draft.approvalId) return draft
  if (heldOutcome(draft, approvalId, true, outcome) === 'wait') return { ...draft, approvalId }
  if (approvalId === null) return initialApprovalDraft(null)
  return { approvalId, early: hasText, held: null }
}

export function textChanged(draft: ApprovalDraft, hasText: boolean): ApprovalDraft {
  return hasText || (!draft.early && !draft.held) ? draft : { ...draft, early: false, held: null }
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
