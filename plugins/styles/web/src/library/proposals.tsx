import { copyOf, localized, type StyleTier } from '@dfs/contracts'
import { Check, ChevronRight, PenLine, X } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { ErrorText } from '@/components/error-text'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Textarea } from '@/components/ui/textarea'
import { adoptProposal, fetchProposals, proposalFileUrl, rejectProposal } from '@/lib/api'
import { embedded, openLinkInHost } from '@/lib/host'
import { cn } from '@/lib/utils'
import { CAPTION_LIMIT, PROPOSAL_TEXT_LIMIT, type ProposalResult, type StyleProposal } from '../../../shared/api'
import {
  appliedText,
  isExampleKind,
  PROPOSAL_KIND_NAMES,
  PROPOSAL_STATUS_NAMES,
  proposalWords,
  SOURCE_KIND_NAMES,
  shownText,
  withConflictNote,
} from '../../../shared/proposals'
import { clock } from '../../../shared/versions'
import { proposalsCopy } from '../copy/library/proposals'
import { useCopy } from '../lib/language'
import { TextDiffView } from './text-diff-view'
import { TierTag } from './tier-lines'

const STALE_TEXT = (): string => copyOf(proposalsCopy).stale

export type ProposalFilter = { style?: string; batch?: string }

export function useProposals(filter: ProposalFilter, revision: number) {
  const [proposals, setProposals] = useState<StyleProposal[] | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const { style, batch } = filter
  useEffect(() => {
    void revision
    void attempt
    if (!style && !batch) return
    const controller = new AbortController()
    fetchProposals({ style, batch }, controller.signal)
      .then((result) => {
        if (result.ok) {
          setFailure(null)
          setProposals(result.proposals)
        } else setFailure(result.error)
      })
      .catch((caught: Error) => {
        if (caught.name !== 'AbortError') setFailure(caught.message)
      })
    return () => controller.abort()
  }, [style, batch, revision, attempt])
  const replace = useCallback((next: StyleProposal) => {
    setProposals((current) => current?.map((item) => (item.id === next.id ? next : item)) ?? current)
  }, [])
  return { proposals, failure, retry: () => setAttempt((n) => n + 1), replace }
}

export function InAppLink({
  link,
  children,
  className,
  onError,
}: {
  link: string
  children: ReactNode
  className?: string
  onError: (message: string) => void
}) {
  const tone = cn('min-w-0 text-left underline-offset-2 hover:underline wrap-anywhere', className)
  if (!embedded)
    return (
      <a href={link} target="_blank" rel="noreferrer" className={tone}>
        {children}
      </a>
    )
  return (
    <button
      type="button"
      className={cn('cursor-pointer', tone)}
      onClick={() => void openLinkInHost(link).catch((caught: Error) => onError(caught.message))}
      data-open-link={link}
    >
      {children}
    </button>
  )
}

export function ProposalSources({
  proposal,
  origin,
  onError,
}: {
  proposal: Pick<StyleProposal, 'sources' | 'projectName' | 'threadTitle'> & { threadId?: string | null }
  origin: boolean
  onError: (message: string) => void
}) {
  const copy = useCopy(proposalsCopy)

  const thread = proposal.threadTitle ?? (proposal.threadId ? copy.chat : null)
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0 text-xs" data-proposal-sources>
      {proposal.sources.map((source) => (
        <li key={`${source.kind}:${source.label}:${source.link ?? ''}`} className="flex min-w-0 items-baseline gap-1.5">
          <span className="shrink-0 text-muted-foreground">{localized(SOURCE_KIND_NAMES[source.kind])}</span>
          {source.link ? (
            <InAppLink link={source.link} onError={onError}>
              {source.label}
            </InAppLink>
          ) : (
            <span className="min-w-0 wrap-anywhere">{source.label}</span>
          )}
        </li>
      ))}
      {origin && (proposal.projectName || thread) ? (
        <li className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-muted-foreground" data-proposal-origin>
          {proposal.projectName ? <span>{proposal.projectName}</span> : null}
          {thread ? (
            proposal.threadId ? (
              <InAppLink link={`/t/${encodeURIComponent(proposal.threadId)}`} onError={onError}>
                {copy.open}
                {thread}
                {copy.close}
              </InAppLink>
            ) : (
              <span>
                {copy.open}
                {thread}
                {copy.close}
              </span>
            )
          ) : null}
        </li>
      ) : null}
    </ul>
  )
}

function Change({ proposal, text, tier }: { proposal: StyleProposal; text: string; tier: StyleTier | null }) {
  if (isExampleKind(proposal.kind))
    return (
      <figure className="m-0 flex min-w-0 flex-col gap-1.5">
        {proposal.example ? (
          <a
            href={proposalFileUrl(proposal.id)}
            target="_blank"
            rel="noreferrer"
            className="block aspect-video max-w-80 overflow-hidden rounded-lg border bg-muted"
          >
            <img
              src={proposalFileUrl(proposal.id)}
              alt={text}
              loading="lazy"
              className="size-full object-contain"
              data-proposal-image
            />
          </a>
        ) : null}
        <figcaption className="text-sm wrap-anywhere">
          {proposal.status === 'pending' && proposal.current !== null ? (
            <TextDiffView before={proposal.current} after={withConflictNote(text, proposal.conflict)} />
          ) : (
            text
          )}
        </figcaption>
      </figure>
    )
  if (proposal.status === 'pending') {
    const before = proposal.current ?? ''
    const after = appliedText(
      before,
      proposal.find,
      text,
      proposal.conflict,
      tier ? { tier, fallback: proposal.sectionTier } : null,
    )
    if (after !== null) return <TextDiffView before={before} after={after} />
  }
  return (
    <TextDiffView
      before={proposal.find ?? ''}
      after={proposal.status === 'adopted' ? withConflictNote(text, proposal.conflict) : text}
    />
  )
}

function StatusBadge({ proposal }: { proposal: StyleProposal }) {
  const copy = useCopy(proposalsCopy)

  if (proposal.status === 'pending') return null
  return (
    <Badge
      variant={proposal.status === 'adopted' ? 'success' : 'outline'}
      className="shrink-0"
      data-proposal-status={proposal.status}
    >
      {localized(PROPOSAL_STATUS_NAMES[proposal.status])}
      {proposal.status === 'adopted' && proposal.edited ? copy.edited : ''}
    </Badge>
  )
}

export function ProposalItem({
  proposal,
  sectionName,
  origin = false,
  onDone,
}: {
  proposal: StyleProposal
  sectionName: string
  origin?: boolean
  onDone: (proposal: StyleProposal) => void
}) {
  const copy = useCopy(proposalsCopy)

  const [editing, setEditing] = useState<string | null>(null)
  const [tier, setTier] = useState<StyleTier | null>(proposal.tier)
  const [busy, setBusy] = useState<'adopt' | 'reject' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const pending = proposal.status === 'pending'
  const example = isExampleKind(proposal.kind)
  const text = editing ?? shownText(proposal)
  const limit = example ? CAPTION_LIMIT : PROPOSAL_TEXT_LIMIT
  const tooLong = text.trim().length > limit
  const empty = !text.trim() && !proposal.find

  const decide = async (kind: 'adopt' | 'reject', send: () => Promise<ProposalResult>) => {
    setBusy(kind)
    setError(null)
    try {
      const result = await send()
      if (!result.ok) return setError(result.error)
      setEditing(null)
      onDone(result.proposal)
    } catch (caught) {
      setError((caught as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const adopt = () =>
    void decide('adopt', () =>
      adoptProposal(
        proposal.id,
        editing === null ? undefined : editing,
        tier !== proposal.tier ? (tier ?? undefined) : undefined,
      ),
    )
  const reject = () => void decide('reject', () => rejectProposal(proposal.id))

  return (
    <li
      className="flex min-w-0 flex-col gap-2 border-b py-3 last:border-b-0"
      data-proposal={proposal.id}
      data-proposal-kind={proposal.kind}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <Badge variant={proposal.kind === 'counter' ? 'error' : 'secondary'} className="shrink-0">
          {localized(PROPOSAL_KIND_NAMES[proposal.kind])}
        </Badge>
        {tier ? <TierTag tier={tier} disabled={!pending || busy !== null} onChange={setTier} /> : null}
        <span className="min-w-0 truncate text-sm">
          {proposalWords(proposal)} {copy.dotOpen}
          {sectionName}
          {copy.close}
        </span>
        <span className="flex-1" />
        <StatusBadge proposal={proposal} />
        {proposal.decidedAt ? (
          <span className="shrink-0 text-muted-foreground text-xs">{clock(proposal.decidedAt)}</span>
        ) : null}
      </div>
      {editing !== null ? (
        <Textarea
          value={editing}
          aria-label={example ? copy.reason : copy.editedText}
          aria-invalid={tooLong || empty ? true : undefined}
          className="text-sm"
          autoFocus
          onChange={(event) => setEditing(event.currentTarget.value)}
          data-proposal-edit
        />
      ) : null}
      <Change proposal={proposal} text={text} tier={tier} />
      {proposal.stale ? <p className="text-warning-foreground text-xs">{STALE_TEXT()}</p> : null}
      {proposal.conflict ? (
        <p className="text-warning-foreground text-xs wrap-anywhere" data-proposal-conflict>
          {copy.differsPrefix}
          {proposal.conflict.chapter}
          {copy.differsSuffix}
          {proposal.conflict.says}
        </p>
      ) : null}
      <p className="text-muted-foreground text-sm wrap-anywhere" data-proposal-reason>
        {proposal.reason}
      </p>
      <ProposalSources proposal={proposal} origin={origin} onError={setError} />
      {error ? (
        <p className="text-destructive-foreground text-xs wrap-anywhere" role="alert" data-proposal-error>
          <ErrorText text={error} />
        </p>
      ) : null}
      {pending ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            loading={busy === 'adopt'}
            disabled={busy !== null || proposal.stale || tooLong || empty}
            onClick={adopt}
            data-proposal-adopt
          >
            <Check />
            {copy.adopt}
          </Button>
          {editing === null ? (
            <Button
              size="sm"
              variant="outline"
              disabled={busy !== null || proposal.stale}
              onClick={() => setEditing(proposal.text)}
              data-proposal-edit-start
            >
              <PenLine />
              {copy.editAdopt}
            </Button>
          ) : (
            <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => setEditing(null)}>
              {copy.cancel}
            </Button>
          )}
          {editing === null ? (
            <Button
              size="sm"
              variant="ghost"
              loading={busy === 'reject'}
              disabled={busy !== null}
              onClick={reject}
              data-proposal-reject
            >
              <X />
              {copy.reject}
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}

export function ProposalList({
  proposals,
  sectionName,
  origin = false,
  onDone,
}: {
  proposals: readonly StyleProposal[]
  sectionName: (id: string) => string
  origin?: boolean
  onDone: (proposal: StyleProposal) => void
}) {
  return (
    <ul className="m-0 flex min-w-0 list-none flex-col p-0">
      {proposals.map((proposal) => (
        <ProposalItem
          key={proposal.id}
          proposal={proposal}
          sectionName={sectionName(proposal.section)}
          origin={origin}
          onDone={onDone}
        />
      ))}
    </ul>
  )
}

export function ProposalsTab({
  proposals,
  failure,
  sectionName,
  onRetry,
  onDone,
}: {
  proposals: readonly StyleProposal[] | null
  failure: string | null
  sectionName: (id: string) => string
  onRetry: () => void
  onDone: (proposal: StyleProposal) => void
}) {
  const copy = useCopy(proposalsCopy)

  if (failure)
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm" role="alert">
        <span className="text-destructive-foreground">
          <ErrorText text={failure} />
        </span>
        <Button size="xs" variant="outline" onClick={onRetry}>
          {copy.retry}
        </Button>
      </div>
    )
  if (!proposals) return <p className="text-muted-foreground text-sm">{copy.loading}</p>
  const waiting = proposals.filter((proposal) => proposal.status === 'pending')
  const decided = proposals
    .filter((proposal) => proposal.status !== 'pending')
    .sort((a, b) => (b.decidedAt ?? 0) - (a.decidedAt ?? 0))
  return (
    <section
      className="flex min-w-0 max-w-3xl flex-col gap-2"
      aria-label={copy.proposals}
      data-proposals={waiting.length}
    >
      {waiting.length ? (
        <ProposalList proposals={waiting} sectionName={sectionName} origin onDone={onDone} />
      ) : (
        <p className="text-muted-foreground text-sm">{copy.none}</p>
      )}
      {decided.length ? (
        <Collapsible className="flex min-w-0 flex-col gap-1">
          <CollapsibleTrigger
            className="group flex w-fit cursor-pointer items-center gap-1 text-muted-foreground text-sm hover:text-foreground"
            data-proposals-decided={decided.length}
          >
            <ChevronRight className="size-4 transition-transform group-data-panel-open:rotate-90" />
            {copy.handledCount(decided.length)}
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <ProposalList proposals={decided} sectionName={sectionName} origin onDone={onDone} />
          </CollapsiblePanel>
        </Collapsible>
      ) : null}
    </section>
  )
}
