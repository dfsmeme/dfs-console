import { useEffectThread } from '@/effects/curating'
import { CuratingBadge, useCurationThread } from './curating'
import { isCurationBroken } from './curating-state'
import type { ShelfDraft } from './shelf'

function StyleRevising({ draft }: { draft: Extract<ShelfDraft, { type: 'style' }> }) {
  return <CuratingBadge broken={isCurationBroken(useCurationThread(draft))} />
}

function EffectRevising({ draft }: { draft: Extract<ShelfDraft, { type: 'effect' }> }) {
  return <CuratingBadge broken={isCurationBroken(useEffectThread(draft))} />
}

export function RevisingBadge({ draft }: { draft: ShelfDraft }) {
  return draft.type === 'style' ? <StyleRevising draft={draft} /> : <EffectRevising draft={draft} />
}
