import { localized } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { keepFocus } from '@dfs/ui/lib/keep-focus'
import { useCopy } from '@dfs/ui/lib/language'
import { useEffect, useRef } from 'react'
import { reportHeight, tellHost } from '@/lib/host'
import type { StyleProposal } from '../../../shared/api'
import { decisionNote } from '../../../shared/proposals'
import { sectionList } from '../../../shared/sections'
import { proposalCardCopy } from '../copy/library/proposal-card'
import { ProposalList, useProposals } from './proposals'
import { useStages } from './use-stages'

export function ProposalCard({ batch, revision }: { batch: string; revision: number }) {
  const copy = useCopy(proposalCardCopy)

  const root = useRef<HTMLDivElement>(null)
  const stages = useStages()
  const { proposals, failure, retry, replace } = useProposals({ batch }, revision)

  useEffect(() => {
    if (root.current) return reportHeight(root.current)
  }, [])
  useEffect(() => {
    if (root.current) return keepFocus(root.current)
  }, [])

  const sections = sectionList(stages?.stages ?? [], proposals?.map((proposal) => proposal.section) ?? [])
  const sectionName = (id: string) => localized(sections.find((section) => section.id === id)?.name ?? id)
  const styleName = proposals?.[0]?.styleName ?? ''
  const waiting = proposals?.filter((proposal) => proposal.status === 'pending').length ?? 0

  const done = (next: StyleProposal) => {
    replace(next)
    const list = proposals?.map((item) => (item.id === next.id ? next : item)) ?? [next]
    const note = decisionNote(styleName, list, sectionName)
    if (note) void tellHost(note.text, note.summary).catch(() => {})
  }

  return (
    <div ref={root} className="flex min-w-0 flex-col px-3 pt-2.5 pb-0.5" data-proposal-card={batch}>
      <div className="flex min-w-0 items-baseline gap-2">
        <h2 className="min-w-0 truncate font-medium text-sm">
          {copy.title} {styleName || '…'}
        </h2>
        {proposals?.length ? (
          <span className="shrink-0 text-muted-foreground text-xs" data-proposal-waiting={waiting}>
            {waiting ? copy.waiting(waiting) : copy.allDone}
          </span>
        ) : null}
      </div>
      {failure ? (
        <div className="flex flex-wrap items-center gap-2 py-3 text-sm" role="alert">
          <span className="text-destructive-foreground">
            <ErrorText text={failure} />
          </span>
          <Button size="xs" variant="outline" onClick={retry}>
            {copy.retry}
          </Button>
        </div>
      ) : proposals === null ? (
        <p className="py-3 text-muted-foreground text-sm">{copy.loading}</p>
      ) : proposals.length ? (
        <ProposalList proposals={proposals} sectionName={sectionName} onDone={done} />
      ) : (
        <p className="py-3 text-muted-foreground text-sm">{copy.notFound}</p>
      )}
    </div>
  )
}
