import { DELEGATED_THREAD_PREFIX } from '@dfs/contracts/uploads'
import { randomUuid } from '@dfs/ui/lib/random-uuid'
import type { HandoffDraft } from './handoff'
import { PendingFiles } from './uploads/pending-files'

export interface AgentDraft {
  session: string
  uploadId: string
  files: PendingFiles
  text: string
  cards: HandoffDraft[]
  stamp?: string
  answer?: { task: string; text: string }
  submission?: AgentSubmission
}

export function newAgentDraft(session = `${DELEGATED_THREAD_PREFIX}${randomUuid()}`): AgentDraft {
  return { session, uploadId: randomUuid(), files: new PendingFiles(), text: '', cards: [] }
}

export function draftThreadKey(draft: AgentDraft, stamp: string | null | undefined) {
  return stamp ? `${draft.session}:${stamp}:${draft.uploadId}` : ''
}

export interface AgentSubmission {
  answerTo?: string
  id: string
  session: string
  uploadId: string
  text: string
}

export function parseAgentSubmission(raw: string | null, session?: string): AgentSubmission | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw)
    if (
      typeof value?.id === 'string' &&
      typeof value.session === 'string' &&
      value.session.startsWith(DELEGATED_THREAD_PREFIX) &&
      (!session || value.session === session) &&
      typeof value.uploadId === 'string' &&
      typeof value.text === 'string' &&
      (value.answerTo === undefined || typeof value.answerTo === 'string')
    )
      return value
  } catch {}
  return null
}

export function agentSubmissionState(
  draft: AgentDraft | undefined,
  shared: AgentSubmission | null,
  sending: string | null,
) {
  const local = draft?.submission
  const submission = local ?? shared
  const detached = local && local.id !== shared?.id ? local : null
  return { submission, detached, busy: !!submission && !detached && submission.id === sending }
}

export function removeSubmittedDraft(drafts: Record<string, AgentDraft>, key: string, sent: AgentSubmission) {
  const draft = drafts[key]
  if (draft?.submission?.id !== sent.id || draft.session !== sent.session || draft.uploadId !== sent.uploadId)
    return drafts
  if (sent.answerTo) {
    const answer = draft.answer?.task === sent.answerTo && draft.answer.text === sent.text ? undefined : draft.answer
    return { ...drafts, [key]: { ...draft, answer, submission: undefined } }
  }
  if (draft.text !== sent.text) return { ...drafts, [key]: { ...draft, submission: undefined } }
  const next = { ...drafts }
  delete next[key]
  return next
}
