import { type CiteRef, COMPOSE_TEXT_LIMIT, type ComposeRef, copyOf, listSeparator } from '@dfs/contracts'
import { compose } from '@dfs/ui/lib/compose'
import { groupHandoff } from '@dfs/ui/lib/group-handoff'
import type { ShotListState } from '../../../shared/api'
import { referAgentText } from '../agent-text/board/refer'
import { referCopy } from '../copy/board/refer'
import { findShot, shotSource } from './format'
import { refCard } from './hand-off'

export function inOrder(state: Pick<ShotListState, 'shots' | 'motions'>, ids: ReadonlySet<string>) {
  return {
    shots: state.shots.filter((shot) => ids.has(shot.id)).map((shot) => shot.id),
    motions: state.motions.filter((motion) => ids.has(motion.id)).map((motion) => motion.id),
  }
}

export function selectedRefs({
  shots,
  motions,
}: {
  shots: readonly string[]
  motions: readonly string[]
}): ComposeRef[] {
  return [
    ...shots.map((id) => ({ kind: 'shot' as const, id })),
    ...motions.map((id) => ({ kind: 'motion' as const, id })),
  ]
}

export function groupCard(state: ShotListState, ids: readonly string[]) {
  const { shots, motions } = inOrder(state, new Set(ids))
  const first = shots[0] ?? state.motions.find((motion) => motion.id === motions[0])?.from
  if (!first) return null
  const spans = new Map(state.motions.map((motion) => [motion.id, `${motion.from}–${motion.to}`]))
  const coverText = (id: string) => `${id} (${spans.get(id)})`
  const single = shots.length === 1 && !motions.length ? refCard(state, first) : null
  const refs = selectedRefs({ shots, motions })
  if (single) return { first, title: single.title, text: single.text, handoff: single.handoff, refs }
  const copy = copyOf(referCopy)
  const say = copyOf(referAgentText)
  return {
    first,
    title: [shots.length ? copy.shots(shots.length) : '', motions.length ? copy.motions(motions.length) : '']
      .filter(Boolean)
      .join(listSeparator()),
    text: [
      shots.length ? say.shots(shots.join(', ')) : '',
      motions.length ? say.motions(motions.map(coverText).join(', ')) : '',
    ]
      .filter(Boolean)
      .join('\n'),
    handoff: groupHandoff('shots', [...shots, ...motions]),
    refs,
  }
}

export function referInChat(state: ShotListState, ids: readonly string[], cite?: CiteRef): Promise<boolean> {
  const card = groupCard(state, ids)
  if (!card) return Promise.resolve(false)
  const extra = {
    source: shotSource(card.first),
    handoff: card.handoff,
    refs: card.refs,
    showToast: false,
    ...(cite ? { cite } : {}),
  }
  if (card.text.length > COMPOSE_TEXT_LIMIT) return compose({ ok: false, error: copyOf(referCopy).tooLong }, extra)
  return compose({ ok: true, title: card.title, text: card.text }, extra)
}

export function referred(state: ShotListState, selected: ReadonlySet<string>, id: string): readonly string[] {
  return selected.has(id) && findShot(state, id) ? [...selected] : [id]
}
