import { copyOf } from '@dfs/contracts'
import { Alert, AlertDescription, AlertTitle } from '@dfs/ui/components/ui/alert'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Checkbox } from '@dfs/ui/components/ui/checkbox'
import { Input } from '@dfs/ui/components/ui/input'
import { Label } from '@dfs/ui/components/ui/label'
import { Radio, RadioGroup } from '@dfs/ui/components/ui/radio-group'
import { cn } from '@dfs/ui/lib/utils'
import { Check, CircleHelp, CircleSlash, MessageSquareText } from 'lucide-react'
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react'
import { ChatAccessContext } from '@/lib/chat-access'
import {
  answeredCount,
  answerSummary,
  draftAnswers,
  emptyDrafts,
  isAnswered,
  optionLabel,
  pickOption,
  pickOther,
  type QuestionDraft,
  shownPreview,
} from '@/lib/question-draft'
import type { TimelineEntry } from '@/lib/thread-state'
import type { ApprovalDecision, Question, QuestionAnswer } from '../../../../shared/api'
import { questionCardCopy } from '../../copy/components/chat/question-card'
import { useCopy } from '../../lib/language'

type ApprovalEntry = Extract<TimelineEntry, { kind: 'approval' }>

export type RespondHandler = (approvalId: string, decision: ApprovalDecision, answers?: QuestionAnswer[]) => void

const OTHER = '__other__'

function questionsOf(entry: ApprovalEntry) {
  return entry.request.kind === 'question' ? entry.request.questions : []
}

function OptionText({ label, description }: { label: string; description: string }) {
  const copy = useCopy(questionCardCopy)

  const { text, recommended } = optionLabel(label)
  return (
    <span className="flex min-w-0 flex-col gap-0.5 [word-break:normal] wrap-anywhere">
      <span className="flex min-w-0 flex-wrap items-center gap-1.5 font-medium text-foreground text-sm leading-5">
        {text}
        {recommended ? <Badge variant="info">{copy.recommended}</Badge> : null}
      </span>
      {description ? <span className="break-words text-muted-foreground text-xs">{description}</span> : null}
    </span>
  )
}

const OPTION_ROW =
  'flex min-w-0 font-normal cursor-pointer items-start gap-2.5 rounded-lg border bg-card px-2.5 py-1.5 wrap-anywhere transition-colors hover:bg-accent/50 has-data-checked:border-foreground/50 has-data-checked:bg-foreground/5 has-disabled:cursor-not-allowed has-disabled:opacity-64'

function OtherInput({
  value,
  disabled,
  onChange,
}: {
  value: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  const copy = useCopy(questionCardCopy)

  return (
    <Input
      size="sm"
      autoFocus
      aria-label={copy.custom}
      placeholder={copy.customPlaceholder}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

function QuestionOptions({
  question,
  draft,
  disabled,
  onDraft,
  onFocusOption,
}: {
  question: Question
  draft: QuestionDraft
  disabled: boolean
  onDraft: (draft: QuestionDraft) => void
  onFocusOption: (label: string | null) => void
}) {
  const copy = useCopy(questionCardCopy)

  const other = <OptionText label={copy.other} description="" />
  if (question.multiSelect) {
    return (
      <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0" aria-label={question.question}>
        {question.options.map((option) => (
          <Label key={option.label} className={OPTION_ROW}>
            <Checkbox
              className="mt-0.5"
              checked={draft.picked.includes(option.label)}
              disabled={disabled}
              onCheckedChange={() => onDraft(pickOption(draft, question, option.label))}
            />
            <OptionText label={option.label} description={option.description} />
          </Label>
        ))}
        <Label className={OPTION_ROW}>
          <Checkbox
            className="mt-0.5"
            checked={draft.otherOn}
            disabled={disabled}
            onCheckedChange={() => onDraft(pickOther(draft, question))}
          />
          {other}
        </Label>
        {draft.otherOn ? (
          <OtherInput
            value={draft.other}
            disabled={disabled}
            onChange={(value) => onDraft({ ...draft, other: value })}
          />
        ) : null}
      </fieldset>
    )
  }
  const value = draft.otherOn ? OTHER : (draft.picked[0] ?? null)
  return (
    <RadioGroup
      aria-label={question.question}
      className="flex min-w-0 flex-col gap-1.5"
      value={value}
      disabled={disabled}
      onValueChange={(next) =>
        onDraft(next === OTHER ? pickOther(draft, question) : pickOption(draft, question, String(next)))
      }
      onMouseLeave={() => onFocusOption(null)}
    >
      {question.options.map((option) => (
        <Label
          key={option.label}
          className={OPTION_ROW}
          onMouseEnter={() => onFocusOption(option.label)}
          onFocus={() => onFocusOption(option.label)}
        >
          <Radio className="mt-0.5" value={option.label} />
          <OptionText label={option.label} description={option.description} />
        </Label>
      ))}
      <Label className={OPTION_ROW} onMouseEnter={() => onFocusOption(null)}>
        <Radio className="mt-0.5" value={OTHER} />
        {other}
      </Label>
      {draft.otherOn ? (
        <OtherInput value={draft.other} disabled={disabled} onChange={(next) => onDraft({ ...draft, other: next })} />
      ) : null}
    </RadioGroup>
  )
}

function QuestionPane({
  question,
  draft,
  disabled,
  onDraft,
}: {
  question: Question
  draft: QuestionDraft
  disabled: boolean
  onDraft: (draft: QuestionDraft) => void
}) {
  const copy = useCopy(questionCardCopy)

  const [focused, setFocused] = useState<string | null>(null)
  const preview = shownPreview(question, draft, focused)
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-question={question.header}>
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="select-text break-words font-medium text-foreground text-sm leading-5">{question.question}</p>
        <p className="text-muted-foreground text-xs">{question.multiSelect ? copy.multi : copy.single}</p>
      </div>
      <div className={cn('grid min-w-0 gap-2', preview && '@lg:grid-cols-2')}>
        <QuestionOptions
          question={question}
          draft={draft}
          disabled={disabled}
          onDraft={onDraft}
          onFocusOption={setFocused}
        />
        {preview ? (
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-muted-foreground text-xs">
              {copy.preview}
              {optionLabel(preview.label).text}
            </span>
            <pre className="max-h-36 min-w-0 select-text overflow-auto whitespace-pre rounded-lg border bg-muted px-2.5 py-2 font-mono text-xs text-foreground leading-relaxed">
              {preview.text}
            </pre>
          </div>
        ) : null}
      </div>
      <Input
        size="sm"
        aria-label={copy.noteLabel}
        placeholder={copy.notePlaceholder}
        value={draft.note}
        disabled={disabled}
        onChange={(event) => onDraft({ ...draft, note: event.target.value })}
      />
    </div>
  )
}

function QuestionTabs({
  questions,
  drafts,
  current,
  onSelect,
}: {
  questions: Question[]
  drafts: QuestionDraft[]
  current: number
  onSelect: (index: number) => void
}) {
  const copy = useCopy(questionCardCopy)

  return (
    <div className="flex min-w-0 flex-wrap gap-1.5" role="tablist" aria-label={copy.questions}>
      {questions.map((question, index) => {
        const done = isAnswered(drafts[index] as QuestionDraft)
        return (
          <Button
            key={question.question}
            size="xs"
            variant={index === current ? 'outline' : 'ghost'}
            role="tab"
            aria-selected={index === current}
            className={cn(
              'h-auto max-w-full whitespace-normal rounded-full py-1 wrap-anywhere',
              index === current ? 'border-foreground/40' : 'text-muted-foreground',
            )}
            onClick={() => onSelect(index)}
          >
            {done ? <Check className="text-foreground" /> : null}
            {question.header || copy.questionN(index + 1)}
          </Button>
        )
      })}
    </div>
  )
}

interface AnswerSheet {
  drafts: QuestionDraft[]
  current: number
}
const QuestionContext = createContext<{
  sheets: Map<string, AnswerSheet>
  save: (id: string, sheet: AnswerSheet) => void
} | null>(null)
export function QuestionScope({ pending, children }: { pending: TimelineEntry[]; children: ReactNode }) {
  const [sheets, setSheets] = useState(() => new Map<string, AnswerSheet>())
  useEffect(() => {
    const keep = new Set(pending.map((entry) => entry.key))
    if ([...sheets.keys()].some((id) => !keep.has(id))) setSheets(new Map([...sheets].filter(([id]) => keep.has(id))))
  }, [pending, sheets])
  const save = (id: string, sheet: AnswerSheet) => setSheets((before) => new Map(before).set(id, sheet))
  return <QuestionContext.Provider value={{ sheets, save }}>{children}</QuestionContext.Provider>
}

export function PendingQuestion({
  independent = false,
  entry,
  responding,
  onRespond,
}: {
  independent?: boolean
  entry: ApprovalEntry
  responding: boolean
  onRespond: RespondHandler
}) {
  const copy = useCopy(questionCardCopy)

  const questions = questionsOf(entry)
  const { paused } = useContext(ChatAccessContext)
  const shared = useContext(QuestionContext)
  const scope = independent ? null : shared
  const [local, setLocal] = useState(() => ({ drafts: emptyDrafts(questions), current: 0 }))
  const { drafts, current } = scope?.sheets.get(entry.key) ?? local
  const save = (sheet: AnswerSheet) => (scope ? scope.save(entry.key, sheet) : setLocal(sheet))
  const setCurrent = (current: number) => save({ current, drafts })
  const question = questions[current]
  const draft = drafts[current]
  const answered = answeredCount(drafts)
  const ready = answered === questions.length && questions.length > 0
  const setDraft = (next: QuestionDraft) =>
    save({ current, drafts: drafts.map((value, index) => (index === current ? next : value)) })
  return (
    <Alert
      variant="default"
      role="region"
      aria-label={copy.agentQuestions}
      data-pending-approval
      data-pending-question
      data-approval-id={entry.approvalId}
      className="@container relative my-1.5 min-w-0 overflow-hidden rounded-xl border-border/60 bg-card p-3 text-xs shadow-xs [@media(max-height:740px)]:p-2.5"
    >
      <AlertTitle className="flex min-w-0 flex-wrap items-baseline gap-x-2 font-medium text-foreground text-sm leading-5">
        <CircleHelp className="size-4 self-center" />
        <h3>{copy.waiting}</h3>
        {questions.length > 1 ? (
          <span className="font-normal text-muted-foreground text-xs">
            {copy.answeredOf(questions.length, answered)}
          </span>
        ) : null}
      </AlertTitle>
      <AlertDescription className="mt-1 min-w-0 gap-1.5 text-xs wrap-anywhere [word-break:normal]">
        {questions.length > 1 ? (
          <QuestionTabs questions={questions} drafts={drafts} current={current} onSelect={setCurrent} />
        ) : null}
        {question && draft ? (
          <QuestionPane key={current} question={question} draft={draft} disabled={responding} onDraft={setDraft} />
        ) : (
          <p>{copy.empty}</p>
        )}
        <div className="flex flex-wrap items-center gap-2 pt-0.5" data-approval-actions>
          {current > 0 ? (
            <Button variant="ghost" size="sm" onClick={() => setCurrent(current - 1)}>
              {copy.previous}
            </Button>
          ) : null}
          {current < questions.length - 1 ? (
            <Button variant="outline" size="sm" onClick={() => setCurrent(current + 1)}>
              {copy.next}
            </Button>
          ) : null}
          <Button
            size="sm"
            loading={responding}
            disabled={paused || !ready || responding}
            title={ready ? undefined : copy.answerAll}
            onClick={() => onRespond(entry.approvalId, 'accept', draftAnswers(drafts))}
          >
            <Check />
            {copy.submit}
          </Button>
          {responding ? <span>{copy.processing}</span> : null}
        </div>
      </AlertDescription>
    </Alert>
  )
}

const RECORD_TITLES = {
  accept: { label: (): string => copyOf(questionCardCopy).answered, icon: MessageSquareText },
  decline: { label: (): string => copyOf(questionCardCopy).unanswered, icon: CircleSlash },
  cancel: { label: (): string => copyOf(questionCardCopy).cancelled, icon: CircleSlash },
  expired: { label: (): string => copyOf(questionCardCopy).expired, icon: CircleSlash },
}

export function ResolvedQuestion({ entry }: { entry: ApprovalEntry }) {
  const copy = useCopy(questionCardCopy)

  const resolution = entry.resolution
  if (!resolution) return null
  const questions = questionsOf(entry)
  const { label, icon: Icon } = RECORD_TITLES[resolution.decision]
  const answers = resolution.decision === 'accept' ? (resolution.answers ?? []) : []
  return (
    <div
      className="my-1.5 flex min-w-0 flex-col gap-1.5 rounded-lg border bg-card px-3 py-2 text-xs"
      data-question-record={resolution.decision}
    >
      <p className="flex items-center gap-1.5 font-medium text-foreground text-sm leading-5">
        <Icon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
        {label()}
      </p>
      <dl className="grid min-w-0 grid-cols-[fit-content(40%)_minmax(0,1fr)] gap-x-3 wrap-anywhere gap-y-1">
        {questions.map((question, index) => {
          const answer = answers[index]
          return (
            <div key={question.question} className="contents">
              <dt className="text-muted-foreground" title={question.question}>
                {question.header || copy.questionN(index + 1)}
              </dt>
              <dd className="select-text break-words text-foreground">
                {answer ? (
                  <>
                    {answerSummary(answer)}
                    {answer.note ? (
                      <span className="text-muted-foreground">
                        {copy.notePrefix}
                        {answer.note}
                        {copy.noteEnd}
                      </span>
                    ) : null}
                  </>
                ) : (
                  <span className="text-muted-foreground">{question.question}</span>
                )}
              </dd>
            </div>
          )
        })}
      </dl>
      {resolution.feedback ? (
        <p className="select-text break-words text-muted-foreground">
          {copy.reply}
          {resolution.feedback}
        </p>
      ) : null}
    </div>
  )
}
