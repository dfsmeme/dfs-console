import { PLUGIN_CARD_QUERY } from '@dfs/contracts'
import { blockNativeMenu } from '@dfs/ui/lib/use-context-menu'
import { useEffect } from 'react'
import { useRevision } from '@/lib/api'
import { embedded, onViewParams, postViewParams, useSelectedRefs } from '@/lib/host'
import { PICKING } from '@/lib/refer'
import {
  navigate,
  opensAsPage,
  readViewState,
  rememberedList,
  shownParams,
  useViewState,
  viewStateFromParams,
} from '@/lib/view-state'
import { PROPOSAL_CARD_PARAM } from '../../shared/api'
import { EffectPage } from './effects/effect-page'
import { LeaveDialog } from './library/dialogs'
import { StyleLibrary } from './library/library'
import { NEW_KEPT, NewPage } from './library/new-page'
import { ProposalCard } from './library/proposal-card'
import { StylePage } from './library/style-page'
import { keptOf } from './library/use-unsaved'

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

const HOST_PAGE = embedded && opensAsPage(embedded, window.location.search)

function Library() {
  const state = useViewState()
  const revision = useRevision()
  const list = state.page === 'list' ? state : rememberedList()
  useSelectedRefs(state.page === 'style' || state.page === 'effect' ? [{ kind: state.page, id: state.id }] : null)
  useEffect(blockNativeMenu, [])
  useEffect(() => {
    if (keptOf(NEW_KEPT) && readViewState(window.location.search).page === 'list') void navigate({ page: 'new' })
  }, [])
  useEffect(() => {
    if (HOST_PAGE || PICKING) postViewParams(shownParams(state))
  }, [state])
  useEffect(
    () =>
      onViewParams((params) => {
        const next = viewStateFromParams(params, state)
        if (next !== state) void navigate(next)
      }),
    [state],
  )
  return (
    <div className="relative h-svh overflow-hidden">
      {list ? <StyleLibrary state={list} hidden={state.page !== 'list'} revision={revision} /> : null}
      {state.page === 'style' ? (
        <StylePage key={state.id} view={state} revision={revision} />
      ) : state.page === 'effect' ? (
        <EffectPage key={state.id} view={state} revision={revision} />
      ) : state.page === 'new' ? (
        <NewPage />
      ) : null}
      <LeaveDialog />
    </div>
  )
}
