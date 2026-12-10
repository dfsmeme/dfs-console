import { localized } from '@dfs/contracts'
import { Info, Sparkles, TriangleAlert } from 'lucide-react'
import { Alert, AlertAction, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@/components/ui/tooltip'
import type { StaleSection } from '../../../shared/api'
import type { SectionInfo } from '../../../shared/sections'
import { usageCopy } from '../copy/library/usage'
import { useCopy } from '../lib/language'
import { type Draft, isUsageEmpty, sectionProblem } from './draft'
import { CHECK_LABEL, DRAFT_LABEL, staleText } from './hand-off'

export function DraftButton({
  reason,
  busy,
  onDraft,
  size = 'sm',
  label = DRAFT_LABEL(),
  testId = 'draft',
}: {
  reason: string | null
  busy: boolean
  onDraft: () => void
  size?: 'sm' | 'default'
  label?: string
  testId?: string
}) {
  const button = (
    <Button
      size={size}
      variant="outline"
      disabled={reason !== null}
      loading={busy}
      onClick={onDraft}
      data-ask-assistant={testId}
    >
      <Sparkles />
      {label}
    </Button>
  )
  if (!reason) return button
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex" />}>{button}</TooltipTrigger>
      <TooltipPopup>{reason}</TooltipPopup>
    </Tooltip>
  )
}

export function UsageTab({
  sections,
  draft,
  readOnly,
  stagesError,
  exampleCounts,
  draftReason,
  drafting,
  stale,
  onChange,
  onDraft,
  onCheck,
  onShowExamples,
  onFocusSection,
}: {
  sections: readonly SectionInfo[]
  draft: Draft
  readOnly: boolean
  stagesError: string | null
  exampleCounts: Readonly<Record<string, number>>
  draftReason: string | null
  drafting: boolean
  stale: readonly StaleSection[]
  onChange: (id: string, text: string) => void
  onDraft: () => void
  onCheck: () => void
  onShowExamples: () => void
  onFocusSection?: (id: string) => void
}) {
  const copy = useCopy(usageCopy)

  const empty = isUsageEmpty(draft.sections)
  const staleOf = new Map(stale.map((item) => [item.section, item]))
  return (
    <div className="flex min-w-0 max-w-[45rem] flex-col gap-5" data-usage>
      {stagesError ? (
        <Alert variant="warning" data-stages-error>
          <TriangleAlert />
          <AlertTitle className="font-normal">
            {copy.stagesFailed}
            {stagesError}
          </AlertTitle>
        </Alert>
      ) : null}
      {empty && !readOnly ? (
        <Alert data-usage-empty>
          <Info />
          <AlertTitle className="font-normal">{copy.empty}</AlertTitle>
          <AlertAction>
            <DraftButton reason={draftReason} busy={drafting} onDraft={onDraft} />
          </AlertAction>
        </Alert>
      ) : null}
      {stale.length && !readOnly ? (
        <Alert variant="warning" data-usage-stale={stale.length}>
          <TriangleAlert />
          <AlertTitle className="font-normal">{copy.staleTitle(stale.length)}</AlertTitle>
          <AlertAction>
            <DraftButton reason={draftReason} busy={drafting} onDraft={onCheck} label={CHECK_LABEL()} testId="check" />
          </AlertAction>
        </Alert>
      ) : null}
      {sections.map((section) => {
        const text = draft.sections[section.id] ?? ''
        const problem = sectionProblem(text)
        const count = exampleCounts[section.id] ?? 0
        const gone = staleOf.get(section.id)
        return (
          <Field key={section.id} className="items-stretch" data-section={section.id}>
            <FieldLabel className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="font-medium">{localized(section.name)}</span>
              {section.pluginName ? (
                <span className="font-normal text-muted-foreground text-xs">{localized(section.pluginName)}</span>
              ) : null}
              {section.declared ? null : (
                <Badge variant="outline" className="self-center" data-orphan>
                  {copy.noPlugin}
                </Badge>
              )}
            </FieldLabel>
            <Textarea
              value={text}
              readOnly={readOnly}
              placeholder={section.summary ? localized(section.summary) : undefined}
              aria-invalid={problem ? true : undefined}
              className="[&_textarea]:max-h-[60svh] [&_textarea]:min-h-24 [&_textarea]:resize-none [&_textarea]:leading-6"
              onChange={(event) => onChange(section.id, event.currentTarget.value)}
              onFocus={() => onFocusSection?.(section.id)}
              data-section-text={section.id}
            />
            {problem ? <FieldDescription className="text-destructive-foreground">{problem}</FieldDescription> : null}
            {gone ? (
              <FieldDescription className="text-warning-foreground wrap-anywhere" data-section-stale={section.id}>
                {copy.goneColon}
                {staleText(gone)}
              </FieldDescription>
            ) : null}
            {count ? (
              <button
                type="button"
                className="w-fit cursor-pointer text-muted-foreground text-xs underline decoration-foreground/30 underline-offset-2 hover:text-foreground"
                onClick={onShowExamples}
                data-section-examples={count}
              >
                {copy.exampleCount(count)}
              </button>
            ) : null}
          </Field>
        )
      })}
    </div>
  )
}
