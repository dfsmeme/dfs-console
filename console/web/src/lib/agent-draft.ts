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
  busy?: boolean
  unknown?: boolean
}

export function newAgentDraft(session = `${DELEGATED_THREAD_PREFIX}${randomUuid()}`): AgentDraft {
  return { session, uploadId: randomUuid(), files: new PendingFiles(), text: '', cards: [] }
}

export function draftThreadKey(draft: AgentDraft, stamp: string | null | undefined) {
  return stamp ? `${draft.session}:${stamp}:${draft.uploadId}` : ''
}
