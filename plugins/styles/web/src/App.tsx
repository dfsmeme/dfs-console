import { PLUGIN_CARD_QUERY } from '@dfs/contracts'
import { blockNativeMenu } from '@dfs/ui/lib/use-context-menu'
import { useEffect } from 'react'
import { useRevision } from '@/lib/api'
import { onViewParams } from '@/lib/host'
import { navigate, useViewState, viewStateFromParams } from '@/lib/view-state'
import { PROPOSAL_CARD_PARAM } from '../../shared/api'
import { EffectPage } from './effects/effect-page'
import { EffectsWall } from './effects/wall'
import { LeaveDialog } from './library/dialogs'
import { NewPage } from './library/new-page'
import { ProposalCard } from './library/proposal-card'
import { StylePage } from './library/style-page'
import { Wall } from './library/wall'

const query = new URLSearchParams(window.location.search)
const CARD_BATCH = query.has(PLUGIN_CARD_QUERY) ? (query.get(PROPOSAL_CARD_PARAM) ?? '') : null
if (CARD_BATCH !== null) document.documentElement.setAttribute('data-card', '')

function Card({ batch }: { batch: string }) {
  const revision = useRevision()
  return <ProposalCard batch={batch} revision={revision} />
}

export function App() {
  return CARD_BATCH === null ? <Library /> : <Card batch={CARD_BATCH} />
}

function Library() {
  const state = useViewState()
  const revision = useRevision()
  useEffect(blockNativeMenu, [])
  useEffect(
    () =>
      onViewParams((params) => {
        const next = viewStateFromParams(params, state)
        if (next !== state) void navigate(next)
      }),
    [state],
  )
  return (
    <>
      {state.page === 'style' ? (
        <StylePage key={state.id} view={state} revision={revision} />
      ) : state.page === 'effect' ? (
        <EffectPage key={state.id} view={state} revision={revision} />
      ) : state.page === 'effects' ? (
        <EffectsWall revision={revision} />
      ) : state.page === 'new' ? (
        <NewPage />
      ) : (
        <Wall revision={revision} />
      )}
      <LeaveDialog />
    </>
  )
}
