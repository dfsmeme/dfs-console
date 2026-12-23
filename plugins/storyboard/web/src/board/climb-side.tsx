import { CLIMB_SEVERITY_NAMES, CLIMB_STATUS_NAMES, climbRoundName, copyOf, type HostClimbIssue } from '@dfs/contracts'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { type Choice, ChoiceSelect } from '@dfs/ui/components/choice-select'
import { Notice } from '@dfs/ui/components/notice'
import { Field, Side } from '@dfs/ui/components/side'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Input } from '@dfs/ui/components/ui/input'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { errorFailure, UNREACHABLE } from '@dfs/ui/lib/failure'
import { focusStop, keepFocus } from '@dfs/ui/lib/keep-focus'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { Check, CheckCheck, PencilLine, RotateCcw, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { type ClimbWriteResponse, fetchClimb, postAdopt, postClimbDecision } from '@/lib/api'
import type { StoryboardState, WriteResponse } from '../../../shared/api'
import type {
  ClimbBrief,
  ClimbProposalsView,
  ItemEdit,
  ProposalItemView,
  ProposalPanelView,
} from '../../../shared/climb'
import { panelCode } from '../../../shared/panel-text'
import { climbSideCopy } from '../copy/board/climb-side'
import type { WriteNotice } from './use-board'

function keyed<T>(values: readonly T[], text: (value: T) => string) {
  const seen = new Map<string, number>()
  return values.map((value) => {
    const base = text(value)
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    return { value, key: `${base}#${count}` }
  })
}

const SEVERITY_TONE = { critical: 'error', major: 'warning', minor: 'secondary' } as const

function secondsText(panel: Pick<ProposalPanelView, 'seconds'>) {
  if (panel.seconds === null) return ''
  return copyOf(climbSideCopy).aboutSeconds(panel.seconds)
}

export function roundChoices(climb: ClimbBrief): Choice[] {
  return climb.rounds
    .filter((round) => round.n > 0 && round.saved)
    .map((round) => ({
      value: String(round.n),
      label: `${climbRoundName(round.n)}${round.n === climb.recommended ? copyOf(climbSideCopy).recommended : ''}`,
    }))
}

function Issues({ title, issues }: { title: string; issues: readonly HostClimbIssue[] }) {
  if (!issues.length) return null
  return (
    <Field label={title}>
      <ul className="flex flex-col gap-1 text-sm">
        {keyed(issues, (issue) => `${issue.severity}${issue.text}`).map(({ value: issue, key }) => (
          <li key={key} className="flex items-baseline gap-1.5 wrap-anywhere">
            <Badge variant={SEVERITY_TONE[issue.severity]} size="sm" className="translate-y-px">
              {copyOf(CLIMB_SEVERITY_NAMES)[issue.severity]}
            </Badge>
            <span className="min-w-0">{issue.text}</span>
          </li>
        ))}
      </ul>
    </Field>
  )
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 gap-2 text-sm">
      <span className="w-14 shrink-0 text-muted-foreground text-xs leading-5">{label}</span>
      <div className="min-w-0 flex-1 wrap-anywhere">{children}</div>
    </div>
  )
}

function PanelBlock({
  panel,
  edit,
  onEdit,
}: {
  panel: ProposalPanelView
  edit: ItemEdit | null
  onEdit: ((edit: ItemEdit) => void) | null
}) {
  const copy = useCopy(climbSideCopy)

  const editing = edit !== null && onEdit !== null
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-testid="climb-panel">
      <div className="flex min-w-0 items-baseline gap-1.5 text-sm">
        <span className="shrink-0 font-medium tabular-nums">
          {panel.number === null ? copy.isNew : panelCode(panel.number - 1)}
        </span>
        {editing ? (
          <Input
            size="sm"
            value={edit.name ?? panel.name}
            placeholder={copy.name}
            aria-label={copy.name}
            onChange={(event) => onEdit({ ...edit, name: event.target.value })}
          />
        ) : (
          <span className="min-w-0 truncate">{panel.name}</span>
        )}
        {secondsText(panel) ? (
          <span className="ms-auto shrink-0 text-muted-foreground text-xs tabular-nums">{secondsText(panel)}</span>
        ) : null}
      </div>
      {panel.lines.length ? (
        <Line label={copy.voice}>
          {keyed(panel.lines, (line) => line).map(({ value, key }) => (
            <p key={key}>{value}</p>
          ))}
        </Line>
      ) : null}
      <Line label={copy.visual}>
        {editing ? (
          <Textarea
            size="sm"
            value={edit.visual ?? panel.visual}
            aria-label={copy.visual}
            onChange={(event) => onEdit({ ...edit, visual: event.target.value })}
          />
        ) : (
          <span className={cn(!panel.visual && 'text-muted-foreground')}>{panel.visual || copy.none}</span>
        )}
      </Line>
      {panel.materials.length ? (
        <Line label={copy.materials}>
          {keyed(panel.materials, (material) => material.id ?? material.label).map(({ value: material, key }) => (
            <p key={key} className={cn(material.missing && 'text-warning-foreground')}>
              {material.label}
            </p>
          ))}
        </Line>
      ) : null}
    </div>
  )
}

function Column({
  title,
  panels,
  empty,
  edits,
  onEdit,
}: {
  title: string
  panels: readonly ProposalPanelView[]
  empty: string
  edits: Record<string, ItemEdit> | null
  onEdit: ((key: string, edit: ItemEdit) => void) | null
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-lg bg-muted/48 p-2.5 dark:bg-muted/32">
      <span className="font-medium text-muted-foreground text-xs">{title}</span>
      {panels.length ? (
        panels.map((panel) => (
          <PanelBlock
            key={panel.key}
            panel={panel}
            edit={edits ? (edits[panel.key] ?? {}) : null}
            onEdit={onEdit ? (edit) => onEdit(panel.key, edit) : null}
          />
        ))
      ) : (
        <span className="text-muted-foreground text-sm">{empty}</span>
      )}
    </div>
  )
}

function decisionBadge(item: ProposalItemView) {
  if (item.decision === 'adopted') return <Badge variant="success">{copyOf(climbSideCopy).adopted}</Badge>
  if (item.decision === 'rejected') return <Badge variant="secondary">{copyOf(climbSideCopy).rejected}</Badge>
  return null
}

function ItemCard({
  item,
  busy,
  disabled,
  onAdopt,
  onReject,
  onRestore,
}: {
  item: ProposalItemView
  busy: boolean
  disabled: boolean
  onAdopt: (edits: Record<string, ItemEdit>) => Promise<boolean>
  onReject: () => void
  onRestore: () => void
}) {
  const copy = useCopy(climbSideCopy)

  const [edits, setEdits] = useState<Record<string, ItemEdit> | null>(null)
  const open = item.decision === null
  const canEdit = item.proposals.length > 0
  return (
    <li
      className={cn(
        '@container flex flex-col gap-2.5 rounded-xl border p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring',
        !open && 'opacity-72',
      )}
      {...focusStop}
      data-testid="climb-item"
      data-item={item.key}
      data-decision={item.decision ?? undefined}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 font-medium text-sm wrap-anywhere">{item.label}</span>
        {decisionBadge(item)}
      </div>
      <div className="grid min-w-0 gap-2 @min-[32rem]:grid-cols-2">
        <Column title={copy.original} panels={item.originals} empty={copy.none} edits={null} onEdit={null} />
        <Column
          title={copy.proposal}
          panels={item.proposals}
          empty={copy.removeIt}
          edits={edits}
          onEdit={edits ? (key, edit) => setEdits((now) => ({ ...now, [key]: edit })) : null}
        />
      </div>
      {item.why.length ? (
        <Field label={copy.reason}>
          {keyed(item.why, (text) => text).map(({ value, key }) => (
            <p key={key} className="text-sm wrap-anywhere">
              {value}
            </p>
          ))}
        </Field>
      ) : null}
      <Issues title={copy.originalIssues} issues={item.before} />
      <Issues title={copy.remainingIssues} issues={item.after} />
      {open && item.blocked ? (
        <p className="text-destructive-foreground text-sm wrap-anywhere" data-testid="climb-blocked">
          {item.blocked}
        </p>
      ) : null}
      {open ? (
        <div className="flex flex-wrap gap-1.5">
          <BusyButton
            size="sm"
            loading={busy}
            disabled={disabled || item.blocked !== null}
            onClick={() =>
              void onAdopt(edits ?? {}).then((done) => {
                if (done) setEdits(null)
              })
            }
            data-testid="climb-adopt"
          >
            <Check />
            {copy.adopt}
          </BusyButton>
          {edits ? (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setEdits(null)}>
              <X />
              {copy.cancelEdit}
            </Button>
          ) : canEdit ? (
            <Button
              variant="outline"
              size="sm"
              disabled={disabled || busy || item.blocked !== null}
              onClick={() => setEdits({})}
              data-testid="climb-edit"
            >
              <PencilLine />
              {copy.editAdopt}
            </Button>
          ) : null}
          {edits ? null : (
            <BusyButton variant="ghost" size="sm" disabled={busy} onClick={onReject} data-testid="climb-reject">
              <X />
              {copy.reject}
            </BusyButton>
          )}
        </div>
      ) : item.decision === 'rejected' ? (
        <div className="flex">
          <BusyButton variant="ghost" size="sm" disabled={busy} onClick={onRestore} data-testid="climb-restore">
            <RotateCcw />
            {copy.restore}
          </BusyButton>
        </div>
      ) : null}
    </li>
  )
}

function useProposals(climbId: string | null, round: number | null, stamp: string) {
  const [view, setView] = useState<ClimbProposalsView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [again, setAgain] = useState(0)
  const request = useMemo(() => ({ climbId, round, stamp, again }), [climbId, round, stamp, again])
  useEffect(() => {
    if (!request.climbId) return
    const controller = new AbortController()
    setLoading(true)
    fetchClimb(request.climbId, request.round, controller.signal)
      .then((response) => {
        if (response.ok) {
          setView(response.view)
          setError(null)
        } else setError(response.error)
      })
      .catch((failure: Error) => {
        if (!controller.signal.aborted) setError(errorFailure(failure, UNREACHABLE()).reason)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [request])
  const reload = useCallback(() => setAgain((now) => now + 1), [])
  return { view: view && view.climb.id === climbId ? view : null, error, loading, reload }
}

export function ClimbSide({
  climbs,
  climbId,
  state,
  disabled,
  onPick,
  onClose,
  onWritten,
  onNotice,
  onChanged,
}: {
  climbs: readonly ClimbBrief[]
  climbId: string | null
  state: StoryboardState
  disabled: boolean
  onPick: (id: string) => void
  onClose: () => void
  onWritten: (response: WriteResponse) => void
  onNotice: (notice: WriteNotice) => void
  onChanged: () => void
}) {
  const copy = useCopy(climbSideCopy)

  const shown = climbs.filter((climb) => climb.status !== 'running' || climb.id === climbId)
  const chosen =
    climbs.find((climb) => climb.id === climbId) ?? shown.find((climb) => climb.pending) ?? shown[0] ?? null
  const [picked, setPicked] = useState<{ climb: string; round: number } | null>(null)
  const round = picked && picked.climb === chosen?.id ? picked.round : null
  const [busy, setBusy] = useState<string | null>(null)
  const brief = chosen ? `${chosen.status}:${chosen.rounds.length}:${chosen.recommended}` : ''
  const { view, error, loading, reload } = useProposals(chosen?.id ?? null, round, `${state.revision}:${brief}`)

  const fail = (text: string) => onNotice({ tone: 'error', text, detail: null, sticky: false })

  const settle = async (key: string, action: () => Promise<ClimbWriteResponse | { ok: true }>) => {
    setBusy(key)
    try {
      const response = await action()
      if ('state' in response) onWritten(response)
      if (!response.ok) {
        fail(response.error)
        return false
      }
      return true
    } catch (failure) {
      fail(errorFailure(failure, UNREACHABLE()).reason)
      return false
    } finally {
      setBusy(null)
      reload()
      onChanged()
    }
  }

  const items = view?.items ?? []
  const open = items.filter((item) => item.decision === null)
  const adoptable = open.filter((item) => item.blocked === null)
  const decided = items.length - open.length
  const choices = chosen ? roundChoices(chosen) : []
  const running = chosen?.status === 'running'

  return (
    <Side
      testId="climb-side"
      title={copy.proposals}
      onClose={onClose}
      actions={loading ? <Spinner className="text-muted-foreground" /> : null}
    >
      {shown.length > 1 ? (
        <ChoiceSelect
          value={chosen?.id ?? ''}
          label={copy.whichClimb}
          choices={shown.map((climb) => ({
            value: climb.id,
            label: `${climb.title}${climb.pending ? copy.pendingCount(climb.pending) : ''}`,
          }))}
          onChange={onPick}
          testId="climb-pick"
        />
      ) : null}
      {!chosen ? <p className="text-muted-foreground text-sm">{copy.noProposals}</p> : null}
      {chosen && running ? (
        <p className="text-muted-foreground text-sm">
          {chosen.title} · {copyOf(CLIMB_STATUS_NAMES).running}
        </p>
      ) : null}
      {error ? <Notice tone="error" title={error} testId="climb-error" /> : null}
      {view?.problem ? <Notice tone="warning" title={view.problem} /> : null}
      {view && chosen ? (
        <div ref={keepFocus} tabIndex={-1} className="flex min-w-0 flex-col gap-3 outline-none">
          <div className="flex flex-wrap items-center gap-2">
            {choices.length > 1 ? (
              <ChoiceSelect
                value={String(view.round)}
                label={copy.whichRound}
                choices={choices}
                onChange={(value) => setPicked({ climb: chosen.id, round: Number(value) })}
                className="w-36"
                testId="climb-round"
              />
            ) : (
              <span className="text-sm">{view.round === null ? '' : climbRoundName(view.round)}</span>
            )}
            <span className="min-w-0 flex-1 text-muted-foreground text-xs tabular-nums">
              {copy.openCount(open.length, decided)}
            </span>
            {adoptable.length > 1 && !running ? (
              <BusyButton
                size="sm"
                variant="outline"
                loading={busy === 'all'}
                disabled={disabled || busy !== null}
                onClick={() =>
                  void settle('all', () =>
                    postAdopt(
                      chosen.id,
                      view.round as number,
                      adoptable.map((item) => item.key),
                    ),
                  )
                }
                data-testid="climb-adopt-all"
              >
                <CheckCheck />
                {copy.adoptAll}
              </BusyButton>
            ) : null}
          </div>
          {view.checks.some((check) => check.includes(copy.failed)) ? (
            <Notice tone="warning" title={copy.checks}>
              <ul className="flex flex-col gap-0.5 text-sm">
                {keyed(view.checks, (check) => check).map(({ value, key }) => (
                  <li key={key} className="wrap-anywhere">
                    {value}
                  </li>
                ))}
              </ul>
            </Notice>
          ) : null}
          {items.length === 0 ? <p className="text-muted-foreground text-sm">{copy.noChanges}</p> : null}
          <ul className="flex flex-col gap-2 empty:hidden">
            {[...open, ...items.filter((item) => item.decision !== null)].map((item) => (
              <ItemCard
                key={`${view.round}-${item.key}-${item.decision}`}
                item={item}
                busy={busy === item.key}
                disabled={disabled || running || (busy !== null && busy !== item.key)}
                onAdopt={(edits) =>
                  settle(item.key, () => postAdopt(chosen.id, view.round as number, [item.key], edits))
                }
                onReject={() =>
                  void settle(item.key, () => postClimbDecision(chosen.id, 'reject', view.round as number, [item.key]))
                }
                onRestore={() =>
                  void settle(item.key, () => postClimbDecision(chosen.id, 'restore', view.round as number, [item.key]))
                }
              />
            ))}
          </ul>
          <Issues title={copy.otherIssues} issues={view.other} />
        </div>
      ) : null}
    </Side>
  )
}
