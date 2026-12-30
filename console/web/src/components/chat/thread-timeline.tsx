import {
  bothOf,
  CONSOLE_CARD_PLUGIN,
  copyOf,
  formatList,
  type LocalizedText,
  listSeparator,
  localized,
} from '@dfs/contracts'
import { ErrorDetail, ErrorText } from '@dfs/ui/components/error-text'
import { PathText } from '@dfs/ui/components/path-text'
import { Alert, AlertDescription, AlertTitle } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { Card } from '@dfs/ui/components/ui/card'
import { ChatBubble } from '@dfs/ui/components/ui/chat/chat-bubble'
import { ChatMessage } from '@dfs/ui/components/ui/chat/chat-message'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@dfs/ui/components/ui/collapsible'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { cn } from '@dfs/ui/lib/utils'
import {
  Brain,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleHelp,
  Clock,
  CornerDownRight,
  Eye,
  Hammer,
  Images,
  Info,
  ListTodo,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  SquarePen,
  SquareTerminal,
  TriangleAlert,
  Undo2,
  Wrench,
  X,
} from 'lucide-react'
import {
  Fragment,
  memo,
  type ReactNode,
  startTransition,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { ChatAccessContext } from '@/lib/chat-access'
import { failureDetail, failureText } from '@/lib/error-text'
import { refillCards, shownCards } from '@/lib/handoff'
import { longMessageLength } from '@/lib/long-message'
import { changedFilesHeading } from '@/lib/path-parts'
import { Link } from '@/lib/router'
import { threadPath } from '@/lib/routes'
import type { ApprovalEntry, TurnEntry, TurnRow } from '@/lib/thread-state'
import { foldLabel, formatDuration, stoppedLabel, type TimelineRow } from '@/lib/timeline-rows'
import { undoNoteSummary, undoNoteText, undoneNotice } from '@/lib/undo-note'
import { contextSummary } from '@/lib/view-bridge'
import {
  approvalCommand,
  firstSentence,
  isWorkItem,
  liveWork,
  mergeToolRuns,
  runSubjects,
  summarizeWork,
  toolLabel,
  unapprovedLabel,
  unapprovedWork,
  unwrapShell,
  type WorkCategory,
  type WorkItem,
  workCategory,
  workIssues,
} from '@/lib/work-log'
import {
  type AgentFailure,
  type CardItem,
  CODEX_IMAGE_TOOL,
  type FileChange,
  type ItemStatus,
  type ThreadItem,
} from '../../../../shared/api'
import { CLIMB_WINDOW } from '../../../../shared/climbs'
import { threadTimelineCopy } from '../../copy/components/chat/thread-timeline'
import { errorTextCopy } from '../../copy/lib/error-text'
import { useCopy, useLanguage } from '../../lib/language'
import { ApprovalActions } from './approval-actions'
import { CHAT_MENU_OPEN, CHAT_MENU_ROW, useChatMenu } from './chat-menu'
import { ClimbCard } from './climb-card'
import { CodexErrorAction, FailureActionButton } from './codex-error-action'
import { DiffBlock } from './diff-block'
import { DiffStatLabel } from './diff-stat-label'
import { HandoffCardView } from './handoff-card'
import { CopyRawButton, LongUserMessage, MessageTime, REVEAL_ON_HOVER, TimelineScrollContext } from './long-message'
import { Markdown, READING } from './markdown'
import { MiddlePath } from './middle-path'
import { PickCard } from './pick-card'
import { PluginCard } from './plugin-card'
import { PendingQuestion, ResolvedQuestion, type RespondHandler } from './question-card'
import { ShellCommandBlock } from './shell-command-block'
import { type ChildApprovalRenderer, isSubtaskItem, SubtaskCard, SubtaskNotes } from './subtask-card'
import { lightboxImages, ToolImages } from './tool-images'
import { TurnChanges } from './turn-changes'
import { WorkLogButton, WorkLogDetails, WorkLogRow } from './work-log'

function shortPath(path: string) {
  const parts = path.split('/').filter(Boolean)
  if (parts.length <= 3) return path
  return `…/${parts.slice(-3).join('/')}`
}

function baseName(path: string) {
  return path.split('/').pop() || path
}

function fileNames(changes: FileChange[]) {
  const names = changes.map((change) => baseName(change.path))
  if (names.length <= 3) return formatList(names)
  return copyOf(threadTimelineCopy).filesAndMore(names.slice(0, 3).join(listSeparator()), names.length)
}

function diffStat(changes: FileChange[]) {
  let additions = 0
  let deletions = 0
  let counted = false
  for (const change of changes) {
    if (!change.diff) continue
    counted = true
    for (const line of change.diff.split('\n')) {
      if (line.startsWith('+++') || line.startsWith('---')) continue
      if (line.startsWith('+')) additions++
      else if (line.startsWith('-')) deletions++
    }
  }
  return counted ? { additions, deletions } : null
}

const CHANGE_KINDS: Record<FileChange['kind'], LocalizedText> = {
  add: bothOf(threadTimelineCopy, 'kindAdd'),
  update: bothOf(threadTimelineCopy, 'kindUpdate'),
  delete: bothOf(threadTimelineCopy, 'kindDelete'),
}

const CHANGE_VERBS: Record<ItemStatus, LocalizedText> = {
  running: bothOf(threadTimelineCopy, 'changeRunning'),
  completed: bothOf(threadTimelineCopy, 'changeDone'),
  failed: bothOf(threadTimelineCopy, 'changeFailed'),
  declined: bothOf(threadTimelineCopy, 'changeDeclined'),
  interrupted: bothOf(threadTimelineCopy, 'changeInterrupted'),
}

const COMMAND_VERBS: Record<ItemStatus, LocalizedText> = {
  running: bothOf(threadTimelineCopy, 'commandRunning'),
  completed: bothOf(threadTimelineCopy, 'commandDone'),
  failed: bothOf(threadTimelineCopy, 'commandFailed'),
  declined: bothOf(threadTimelineCopy, 'commandDeclined'),
  interrupted: bothOf(threadTimelineCopy, 'commandInterrupted'),
}

function Shimmer({ active, children }: { active: boolean; children: ReactNode }) {
  return <span className={cn(active && 'shimmer-text')}>{children}</span>
}

function FailedMark({ status }: { status: ItemStatus }) {
  const copy = useCopy(threadTimelineCopy)

  if (status === 'failed') return <span className="sr-only">{copy.failed}</span>
  if (status === 'declined') return <X aria-label={copy.declined} className="size-3 shrink-0 text-warning-foreground" />
  return null
}

function statusIconClass(status: ItemStatus | null) {
  return status === 'failed' ? 'text-destructive-foreground' : undefined
}

function FileChanges({ changes, dialogFooter }: { changes: FileChange[]; dialogFooter?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      {changes.map((change) => (
        <div key={`${change.kind}:${change.path}`} className="flex min-w-0 flex-col gap-1">
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="shrink-0 text-muted-foreground">{localized(CHANGE_KINDS[change.kind])}</span>
            <PathText path={change.path} className="min-w-0 text-foreground/85" />
          </div>
          {change.diff ? <DiffBlock diff={change.diff} title={change.path} dialogFooter={dialogFooter} /> : null}
        </div>
      ))}
    </div>
  )
}

function ApprovalDiffs({ changes, dialogFooter }: { changes: FileChange[]; dialogFooter: ReactNode }) {
  const withDiff = changes.filter((change) => change.diff)
  if (!withDiff.length) return null
  if (changes.length === 1 && withDiff[0].diff)
    return <DiffBlock diff={withDiff[0].diff} title={withDiff[0].path} dialogFooter={dialogFooter} />
  return <FileChanges changes={withDiff} dialogFooter={dialogFooter} />
}

function OutputBlock({ text, label }: { text: string; label?: string }) {
  if (!text) return null
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {label ? <span className="text-muted-foreground">{label}</span> : null}
      <pre className="max-h-[min(16rem,28dvh)] overflow-auto whitespace-pre-wrap wrap-anywhere rounded-md bg-foreground/5 px-2.5 py-2 font-mono text-foreground/85 text-xs leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {text}
      </pre>
    </div>
  )
}

const APPROVAL_MARKS = {
  accept: { label: bothOf(threadTimelineCopy, 'approved'), icon: ShieldCheck, className: 'text-success-foreground' },
  decline: {
    label: bothOf(threadTimelineCopy, 'approvalDeclined'),
    icon: ShieldX,
    className: 'text-warning-foreground',
  },
  cancel: { label: bothOf(threadTimelineCopy, 'approvalCancelled'), icon: ShieldX, className: 'text-muted-foreground' },
  expired: { label: bothOf(threadTimelineCopy, 'approvalExpired'), icon: ShieldX, className: 'text-muted-foreground' },
}

function ApprovalMark({ approval }: { approval: ApprovalEntry | undefined }) {
  if (!approval?.resolution) return null
  const { label, icon: Icon, className } = APPROVAL_MARKS[approval.resolution.decision]
  return (
    <span className={cn('flex shrink-0 items-center gap-1 text-xs', className)} data-approval-mark>
      <Icon aria-hidden="true" className="size-3.5" />
      {localized(label)}
    </span>
  )
}

function ApprovalFeedback({ approval }: { approval: ApprovalEntry | undefined }) {
  const copy = useCopy(threadTimelineCopy)

  const feedback = approval?.resolution?.feedback
  if (!feedback) return null
  return (
    <p className="ms-7 break-words pb-1 text-muted-foreground text-xs">
      {copy.reason}
      {feedback}
    </p>
  )
}

function ExpandableRow({
  item,
  icon,
  label,
  status,
  trailing,
  after,
  children,
}: {
  item: WorkItem
  icon: ReactNode
  label: ReactNode
  status: ItemStatus | null
  trailing?: ReactNode
  after?: ReactNode
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const menu = useChatMenu({ kind: 'step', item })
  const marks = (
    <>
      {trailing}
      {status ? <FailedMark status={status} /> : null}
    </>
  )
  if (!children) {
    return (
      <WorkLogRow
        {...menu}
        icon={icon}
        iconClassName={statusIconClass(status)}
        label={label}
        trailing={marks}
        className={CHAT_MENU_ROW}
      >
        {after}
      </WorkLogRow>
    )
  }
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger
        render={
          <WorkLogButton
            {...menu}
            className={CHAT_MENU_ROW}
            icon={icon}
            iconClassName={statusIconClass(status)}
            label={label}
            trailing={
              <>
                {marks}
                <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
                  <ChevronRight
                    className={cn(
                      'size-3 text-muted-foreground opacity-70 transition-transform duration-200',
                      open && 'rotate-90',
                    )}
                  />
                </span>
              </>
            }
          />
        }
      />
      {after}
      <CollapsiblePanel>
        <WorkLogDetails>{children}</WorkLogDetails>
      </CollapsiblePanel>
    </Collapsible>
  )
}

function Code({ children }: { children: ReactNode }) {
  return <span className="font-mono text-foreground/80 text-xs">{children}</span>
}

function Subject({ text }: { text: string }) {
  return <span className="text-foreground/80"> {text}</span>
}

function Gist({ text }: { text: string }) {
  return text ? <span className="ms-2 text-muted-foreground/60">{text}</span> : null
}

function PlanCard({ item }: { item: Extract<ThreadItem, { type: 'plan' }> }) {
  const copy = useCopy(threadTimelineCopy)

  return (
    <Card
      render={<section aria-label={copy.plan} />}
      className="gap-2 rounded-xl px-3 py-3 text-sm shadow-none before:hidden"
    >
      <div className="flex items-center gap-2 font-medium">
        <ListTodo className="size-4 text-muted-foreground" />
        {copy.plan}
      </div>
      {item.explanation ? <Markdown text={item.explanation} className="text-muted-foreground" /> : null}
      {item.steps.length ? (
        <ol className="flex flex-col gap-1">
          {item.steps.map((step) => (
            <li key={step.text} className="flex items-start gap-2">
              {step.status === 'completed' ? (
                <CircleCheck className="mt-1 size-3.5 shrink-0 text-success-foreground" />
              ) : step.status === 'in_progress' ? (
                <CircleDot className="mt-1 size-3.5 shrink-0 text-info-foreground" />
              ) : (
                <CircleDashed className="mt-1 size-3.5 shrink-0 text-muted-foreground" />
              )}
              <span
                className={cn('leading-relaxed', step.status === 'completed' && 'text-muted-foreground line-through')}
              >
                {step.text}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </Card>
  )
}

const NOTICE_TONES = {
  info: { icon: Info, className: 'text-muted-foreground' },
  warning: { icon: TriangleAlert, className: 'text-warning-foreground' },
  error: { icon: CircleAlert, className: 'text-destructive-foreground' },
}

function Notice({ tone, children }: { tone: 'info' | 'warning' | 'error'; children: ReactNode }) {
  const { icon: Icon, className } = NOTICE_TONES[tone]
  return (
    <WorkLogRow
      wrapLabel
      icon={<Icon className={cn('size-4', className)} />}
      label={
        <span
          className={cn('block whitespace-pre-wrap wrap-anywhere [word-break:normal]', tone !== 'info' && className)}
        >
          {children}
        </span>
      }
    />
  )
}

function SteerMark({ steer }: { steer: NonNullable<Extract<ThreadItem, { type: 'user' }>['steer']> }) {
  const copy = useCopy(threadTimelineCopy)

  const { idleHistory } = useContext(ChatAccessContext)
  if (steer === 'pending') {
    return (
      <p className="flex items-center gap-1 pe-1 text-muted-foreground text-xs" data-testid="steer-mark">
        {idleHistory ? (
          <CircleHelp className="size-3" aria-hidden="true" />
        ) : (
          <Spinner className="size-3" aria-hidden="true" />
        )}
        {idleHistory ? copy.steerUnconfirmed : copy.steerSending}
      </p>
    )
  }
  if (steer === 'dropped') {
    return (
      <p className="flex items-center gap-1 pe-1 text-warning-foreground text-xs" data-testid="steer-mark">
        <TriangleAlert className="size-3" />
        {copy.steerDropped}
      </p>
    )
  }
  return (
    <p className="flex items-center gap-1 pe-1 text-muted-foreground text-xs" data-testid="steer-mark">
      <CornerDownRight className="size-3" />
      {copy.steer}
    </p>
  )
}

function UndoNote({ note }: { note: string }) {
  const copy = useCopy(threadTimelineCopy)

  return (
    <Collapsible className="max-w-[83%] pe-1 text-muted-foreground" data-testid="message-undo-note">
      <CollapsibleTrigger className="flex cursor-pointer items-start gap-1 rounded-sm text-start outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
        <Undo2 className="mt-0.5 size-3 shrink-0" />
        <span className="min-w-0 break-keep wrap-break-word">
          {copy.alsoTold}
          {undoNoteSummary(note)}
        </span>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <p className="mt-1 whitespace-pre-wrap break-words rounded-md border bg-muted p-2 text-xs text-foreground leading-relaxed">
          {undoNoteText(note)}
        </p>
      </CollapsiblePanel>
    </Collapsible>
  )
}

function MessageContext({ context, summary }: { context: string; summary: string }) {
  const copy = useCopy(threadTimelineCopy)

  return (
    <Collapsible className="max-w-[83%] text-muted-foreground" data-testid="message-view-context">
      <CollapsibleTrigger className="flex cursor-pointer items-start gap-1 rounded-sm text-start outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
        <Info className="mt-0.5 size-3 shrink-0" />
        <span className="min-w-0 break-keep wrap-break-word">
          {copy.alsoTold}
          {summary}
        </span>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <pre className="mt-1 whitespace-pre-wrap break-words rounded-md border bg-muted p-2 font-mono text-xs text-foreground leading-relaxed">
          {context}
        </pre>
      </CollapsiblePanel>
    </Collapsible>
  )
}

function SlashBreaks({ text }: { text: string }) {
  let offset = 0
  return text.split(/(?<=\/)(?=[^\s/])/).map((piece) => {
    const key = offset
    offset += piece.length
    return (
      <Fragment key={key}>
        {key ? <wbr /> : null}
        {piece}
      </Fragment>
    )
  })
}

function UserMessage({
  item,
  resent,
  at,
}: {
  item: Extract<ThreadItem, { type: 'user' }>
  resent: boolean
  at: number | undefined
}) {
  const copy = useCopy(threadTimelineCopy)

  const images = item.images ?? []
  const shown = shownCards(item)
  const words = shown ? shown.words : item.text
  const long = shown ? null : longMessageLength(words)
  const steerBorder = item.steer && 'border border-foreground/20 border-dashed'
  const menu = useChatMenu({ kind: 'message', words, cards: refillCards(shown?.cards ?? []) })
  const bubbleMenu =
    'rounded-2xl rounded-ee-sm bg-foreground/5 data-[menu-open=true]:bg-foreground/10 dark:bg-foreground/10'
  const footer =
    item.steer || resent || item.note || item.context ? (
      <div className="flex w-full flex-col items-end gap-1 text-xs">
        {item.steer ? <SteerMark steer={item.steer} /> : null}
        {resent ? (
          <p className="flex items-center gap-1 pe-1 text-muted-foreground" data-testid="steer-mark">
            <CornerDownRight className="size-3" />
            {copy.steerLate}
          </p>
        ) : null}
        {item.note ? <UndoNote note={item.note} /> : null}
        {item.context ? (
          <MessageContext context={item.context} summary={item.contextSummary ?? contextSummary(item.context)} />
        ) : null}
      </div>
    ) : undefined
  const sender = item.from ? copy.fromThread(item.from.title) : null
  return (
    <ChatMessage
      label={sender ? copy.messageFrom(sender) : item.steer ? copy.ownerSteer : copy.ownerMessage}
      footer={footer}
    >
      {item.from ? (
        <Link
          to={threadPath(item.from.threadId)}
          data-message-from={item.from.threadId}
          className="max-w-[83%] truncate pe-1 text-muted-foreground text-xs underline-offset-2 hover:underline"
        >
          {sender}
        </Link>
      ) : null}
      {item.subtasks?.length ? (
        <div className="w-full max-w-[83%]">
          <SubtaskNotes notes={item.subtasks} />
        </div>
      ) : null}
      {shown ? (
        <ChatBubble
          align="end"
          data-handoff-message
          {...menu}
          className={cn('w-full max-w-full gap-1 p-1', steerBorder, bubbleMenu)}
        >
          {shown.cards.map((card) => (
            <HandoffCardView
              key={card.key}
              source={card.source}
              preview={card.preview}
              title={card.title}
              text={card.text}
              images={lightboxImages(card.images)}
              pick={card.pick}
              omittedImages={card.omittedImages}
              wrapTitle
              className="bg-background/60"
            />
          ))}
          {words ? (
            <div className="whitespace-pre-wrap break-words px-2 pt-0.5 pb-1.5 leading-relaxed">
              <SlashBreaks text={words} />
            </div>
          ) : null}
        </ChatBubble>
      ) : null}
      {!shown && item.pick ? <PickCard pick={item.pick} images={images} /> : null}
      {!shown && !item.pick && images.length ? (
        <div className="w-full max-w-[83%]">
          <ToolImages images={images} />
        </div>
      ) : null}
      {long ? (
        <LongUserMessage length={long} text={words} at={at} {...menu} className={cn(steerBorder, bubbleMenu)} />
      ) : !shown && words ? (
        <div className="relative flex w-full min-w-0 flex-col items-end gap-1 @min-[28rem]/messages:flex-row-reverse @min-[28rem]/messages:gap-1.5">
          <ChatBubble
            align="end"
            {...menu}
            className={cn(
              'max-w-full whitespace-pre-wrap wrap-anywhere leading-relaxed @min-[28rem]/messages:max-w-[83%] @max-[18rem]/messages:px-2.5 @max-[18rem]/messages:py-2',
              steerBorder,
              bubbleMenu,
            )}
          >
            <SlashBreaks text={words} />
          </ChatBubble>
          <div
            className={cn(
              'flex shrink-0 items-center gap-1',
              !footer &&
                '@max-[28rem]/messages:[@media(hover:hover)]:absolute @max-[28rem]/messages:[@media(hover:hover)]:end-0 @max-[28rem]/messages:[@media(hover:hover)]:top-full',
              REVEAL_ON_HOVER,
            )}
            data-message-meta
          >
            <MessageTime at={at} />
            <CopyRawButton text={words} />
          </div>
        </div>
      ) : null}
    </ChatMessage>
  )
}

function SubtaskWake({ notes }: { notes: NonNullable<Extract<ThreadItem, { type: 'user' }>['subtasks']> }) {
  const copy = useCopy(threadTimelineCopy)

  return (
    <div
      role="note"
      aria-label={copy.wroteBack}
      data-subtask-wake
      className="my-1 rounded-lg border border-dashed p-1.5"
    >
      <SubtaskNotes notes={notes} />
    </div>
  )
}

const renderChildApproval: ChildApprovalRenderer = (entry, responding, onRespond) => (
  <PendingApproval entry={entry} responding={responding} onRespond={onRespond} />
)

type ReplyHead = 'own' | 'fold' | undefined

const HEAD_ROW = 'flex min-h-6 min-w-0 items-center gap-2'

function AgentMark() {
  return (
    <span
      aria-hidden="true"
      className="size-3.5 shrink-0 rounded-e-full bg-foreground [clip-path:polygon(0_0,100%_0,100%_100%,0_100%,46%_50%)]"
    />
  )
}

function AssistantReply({
  text,
  at,
  head,
  streaming,
}: {
  text: string
  at?: number
  head: ReplyHead
  streaming: boolean
}) {
  const copy = useCopy(threadTimelineCopy)

  const menu = useChatMenu({ kind: 'reply', markdown: text })
  return (
    <article aria-label={copy.agent} className="group/message relative flex min-w-0 flex-col">
      {head === 'own' ? (
        <div className={cn(HEAD_ROW, 'mb-1.5')}>
          <AgentMark />
          <MessageTime at={at} />
          <CopyRawButton text={text} className={cn('ms-auto', REVEAL_ON_HOVER)} />
        </div>
      ) : null}
      <div {...menu} className={cn('min-w-0 rounded-lg', CHAT_MENU_OPEN)}>
        <Markdown text={text} className={cn('wrap-anywhere', READING)} />
      </div>
      {head || streaming ? null : (
        <CopyRawButton
          text={text}
          className={cn(
            'absolute end-0 bottom-0 bg-popover shadow-xs/5 ring-1 ring-border [@media(hover:none)]:static [@media(hover:none)]:self-end [@media(hover:none)]:bg-transparent [@media(hover:none)]:shadow-none [@media(hover:none)]:ring-0',
            REVEAL_ON_HOVER,
          )}
        />
      )}
    </article>
  )
}

function CardEntry({ item, itemId }: { item: CardItem; itemId: string }) {
  if (item.plugin === CONSOLE_CARD_PLUGIN) return item.window === CLIMB_WINDOW ? <ClimbCard item={item} /> : null
  return <PluginCard item={item} itemId={itemId} />
}

const ItemView = memo(function ItemView({
  at,
  item,
  itemId,
  approval,
  resent,
  head,
}: {
  at?: number
  item: ThreadItem
  itemId: string
  approval: ApprovalEntry | undefined
  resent: boolean
  head?: ReplyHead
}) {
  const copy = useCopy(threadTimelineCopy)

  const status = 'status' in item ? item.status : null
  const unapproved = unapprovedWork(item, approval)
  const active = status === 'running' && !unapproved
  const showVerb = !unapproved || status === 'declined'
  const mark = status === 'declined' && approval?.resolution ? null : status
  const approvalAfter = <ApprovalFeedback approval={approval} />
  switch (item.type) {
    case 'user':
      if (item.subtasks?.length && !item.text && !item.cards?.length && !item.pick && !item.images?.length)
        return <SubtaskWake notes={item.subtasks} />
      return <UserMessage item={item} resent={resent} at={at} />
    case 'assistant':
      return item.text ? <AssistantReply at={at} text={item.text} head={head} streaming={item.streaming} /> : null
    case 'reasoning':
      if (!item.text.trim()) return null
      return (
        <ExpandableRow
          item={item}
          icon={<Brain />}
          label={
            <>
              <Shimmer active={item.streaming}>{item.streaming ? copy.thinkingNow : copy.thinking}</Shimmer>
              <Gist text={firstSentence(item.text)} />
            </>
          }
          status={null}
        >
          <Markdown text={item.text} className="text-muted-foreground text-xs" />
        </ExpandableRow>
      )
    case 'command': {
      const command = unwrapShell(item.command)
      return (
        <ExpandableRow
          item={item}
          icon={<SquareTerminal />}
          label={
            <Shimmer active={active}>
              {showVerb ? localized(COMMAND_VERBS[item.status]) : null} <Code>{command}</Code>
            </Shimmer>
          }
          status={mark}
          trailing={<ApprovalMark approval={approval} />}
          after={approvalAfter}
        >
          <div className="rounded-md bg-foreground/5 px-2.5 py-2 text-xs">
            <ShellCommandBlock command={command} />
          </div>
          <OutputBlock text={item.output} />
          {item.exitCode !== null && item.exitCode !== 0 ? (
            <span className="text-destructive-foreground">
              {copy.exitCode} {item.exitCode}
            </span>
          ) : null}
        </ExpandableRow>
      )
    }
    case 'file_change': {
      const stat = diffStat(item.changes)
      const applied = active || item.status === 'completed'
      return (
        <ExpandableRow
          item={item}
          icon={<SquarePen />}
          label={
            <Shimmer active={active}>
              {showVerb ? localized(CHANGE_VERBS[item.status]) : null} <Code>{fileNames(item.changes)}</Code>
            </Shimmer>
          }
          status={mark}
          trailing={
            <>
              {stat && (stat.additions || stat.deletions) ? (
                <DiffStatLabel
                  {...stat}
                  layout="inline"
                  muted={!applied}
                  struck={!applied}
                  className="shrink-0 text-xs"
                />
              ) : null}
              <ApprovalMark approval={approval} />
            </>
          }
          after={approvalAfter}
        >
          {item.error ? <OutputBlock label={copy.failReason} text={item.error} /> : null}
          <FileChanges changes={item.changes} />
        </ExpandableRow>
      )
    }
    case 'file_read':
      return (
        <ExpandableRow
          item={item}
          icon={<Eye />}
          label={
            <Shimmer active={active}>
              {unapproved ? null : item.tool.toLowerCase() === 'read' ? copy.read : `${item.tool} `}
              <Code>{shortPath(item.target)}</Code>
            </Shimmer>
          }
          status={mark}
          trailing={<ApprovalMark approval={approval} />}
          after={approvalAfter}
        />
      )
    case 'tool': {
      if (isSubtaskItem(item)) return <SubtaskCard item={item} renderApproval={renderChildApproval} />
      const images = item.images ?? []
      const generated = item.name === CODEX_IMAGE_TOOL
      const previews = images.length ? <ToolImages images={images} /> : null
      return (
        <ExpandableRow
          item={item}
          icon={images.length ? <Images /> : <Wrench />}
          label={
            <Shimmer active={active}>
              <span title={item.name}>
                {item.status === 'interrupted' ? copy.stoppedPrefix : ''}
                {generated ? copy.generateImage : toolLabel(item)}
              </span>
              {item.subject ? <Subject text={item.subject} /> : null}
              {images.length ? <span> · {copyOf(threadTimelineCopy).images(images.length)}</span> : null}
            </Shimmer>
          }
          status={mark}
          trailing={<ApprovalMark approval={approval} />}
          after={
            generated
              ? (previews ??
                (item.output ? <p className="text-destructive-foreground text-xs">{item.output}</p> : null))
              : approvalAfter
          }
        >
          {item.input || (!generated && (item.output || previews)) ? (
            <>
              <OutputBlock label={copy.args} text={item.input} />
              {generated ? null : previews}
              {generated ? null : <OutputBlock label={copy.returned} text={item.output} />}
            </>
          ) : null}
        </ExpandableRow>
      )
    }
    case 'plan':
      return <PlanCard item={item} />
    case 'card':
      return <CardEntry item={item} itemId={itemId} />
    case 'notice':
      return (
        <Notice tone={item.tone}>
          <ErrorText text={item.failure ? failureText(item.text, item.failure) : item.text} />
          {item.failure?.action ? (
            <span className="mt-1.5 flex">
              <FailureActionButton action={item.failure.action} />
            </span>
          ) : null}
        </Notice>
      )
  }
})

type DecisionRequest = Exclude<ApprovalEntry['request'], { kind: 'question' }>

function approvalTitle(request: DecisionRequest) {
  switch (request.kind) {
    case 'command':
      return copyOf(threadTimelineCopy).runCommand
    case 'file_change':
      return request.changes.length
        ? copyOf(threadTimelineCopy).editNames(formatList(request.changes.map((change) => change.path)))
        : copyOf(threadTimelineCopy).editFiles
    case 'tool':
      return copyOf(threadTimelineCopy).callTool(request.name)
    case 'permissions':
      return copyOf(threadTimelineCopy).morePermissions
  }
}

function approvalDetail(request: DecisionRequest) {
  switch (request.kind) {
    case 'command':
      return approvalCommand(request.command)
    case 'file_change':
      return request.changes.some((change) => change.diff)
        ? null
        : request.changes.map((change) => change.path).join('\n')
    case 'tool':
      return request.input || null
    case 'permissions':
      return request.permissions
  }
}

function approvalSummary(request: DecisionRequest) {
  switch (request.kind) {
    case 'command':
      return approvalCommand(request.command)
    case 'file_change':
      return request.changes.length ? fileNames(request.changes) : copyOf(threadTimelineCopy).editFiles
    case 'tool':
      return request.name
    case 'permissions':
      return copyOf(threadTimelineCopy).permissions
  }
}

function ResolvedApproval({ entry }: { entry: ApprovalEntry }) {
  const copy = useCopy(threadTimelineCopy)

  if (entry.request.kind === 'question') return <ResolvedQuestion entry={entry} />
  const resolution = entry.resolution
  if (!resolution) return null
  const summary = approvalSummary(entry.request)
  const { label, icon: Icon, className } = APPROVAL_MARKS[resolution.decision]
  return (
    <WorkLogRow
      icon={<Icon className={cn('size-4', className)} />}
      label={
        <span title={summary}>
          <span className={className}>{localized(label)}</span> <Code>{summary}</Code>
        </span>
      }
    >
      {resolution.feedback ? (
        <p className="ms-7 break-words pb-1 text-muted-foreground text-xs">
          {copy.reason}
          {resolution.feedback}
        </p>
      ) : null}
    </WorkLogRow>
  )
}

function ApprovalHeading({ request, title }: { request: DecisionRequest; title: string }) {
  const copy = useCopy(threadTimelineCopy)

  if (request.kind !== 'file_change' || !request.changes.length)
    return (
      <h3 className="wrap-anywhere">
        {copy.waitingApproval}
        {title}
      </h3>
    )
  const heading = changedFilesHeading(request.changes.map((change) => change.path))
  return (
    <h3 className="flex min-w-0 flex-wrap items-baseline" title={heading.full}>
      <span className="whitespace-pre-wrap">{copy.waitingApprovalEdit} </span>
      {heading.first ? <MiddlePath path={heading.first} className="max-w-full font-mono text-xs" /> : null}
      {heading.more ? (
        <span className="whitespace-pre-wrap">{copyOf(threadTimelineCopy).moreFiles(heading.more + 1)}</span>
      ) : null}
    </h3>
  )
}

export function PendingApproval({
  entry,
  responding,
  onRespond,
}: {
  entry: ApprovalEntry
  responding: boolean
  onRespond: RespondHandler
}) {
  const copy = useCopy(threadTimelineCopy)

  const { request } = entry
  const { paused } = useContext(ChatAccessContext)
  if (request.kind === 'question')
    return <PendingQuestion entry={entry} responding={responding} onRespond={onRespond} />
  const title = approvalTitle(request)
  const detail = approvalDetail(request)
  const actions = (
    <>
      <ApprovalActions
        disabled={paused}
        approvalId={entry.approvalId}
        isResponding={responding}
        onRespond={onRespond}
      />
      {responding ? <span>{copy.processing}</span> : null}
    </>
  )
  return (
    <Alert
      variant="warning"
      role="region"
      aria-label={copy.waitingApprovalOf(title)}
      data-pending-approval
      data-approval-id={entry.approvalId}
      className="relative my-1.5 overflow-hidden py-2.5 ps-4 pe-3 text-xs"
    >
      <span aria-hidden="true" className="absolute inset-y-0 start-0 w-[3px] bg-warning" />
      <ShieldAlert />
      <AlertTitle className="min-w-0 font-medium text-foreground text-sm leading-5">
        <ApprovalHeading request={request} title={title} />
      </AlertTitle>
      <AlertDescription className="mt-1.5 min-w-0 gap-2 text-xs">
        {detail ? (
          <code className="block max-h-40 min-w-0 select-text overflow-auto whitespace-pre-wrap break-all rounded-md border bg-background px-2 py-1.5 font-mono text-foreground text-xs leading-5">
            {detail}
          </code>
        ) : null}
        {request.kind === 'command' && request.cwd ? (
          <span>
            {copy.in} <PathText path={request.cwd} className="font-sans" />
          </span>
        ) : null}
        {'reason' in request && request.reason ? (
          <span className="select-text break-words [word-break:normal]">{request.reason}</span>
        ) : null}
        {request.kind === 'file_change' ? (
          <ApprovalDiffs
            changes={request.changes}
            dialogFooter={
              <>
                <span className="me-auto flex min-w-0 items-center gap-1.5 text-warning-foreground text-xs">
                  <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
                  {copy.approveHere}
                </span>
                {actions}
              </>
            }
          />
        ) : null}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-0.5">{actions}</div>
      </AlertDescription>
    </Alert>
  )
}

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])
  return now
}

export function WorkingStatus({ startedAt, waitingSince }: { startedAt: number | null; waitingSince: number | null }) {
  const copy = useCopy(threadTimelineCopy)

  const since = waitingSince ?? startedAt
  const now = useNow(since !== null)
  const waiting = waitingSince !== null
  const elapsed = since === null ? null : formatDuration(Math.max(waiting ? 1000 : 0, now - since))
  return (
    <div
      className="flex min-h-6 min-w-0 items-center gap-1.5 pt-3 text-muted-foreground text-xs tabular-nums"
      data-chat-working={!waiting || undefined}
      data-chat-waiting={waiting || undefined}
    >
      {waiting ? (
        <Clock aria-hidden="true" className="size-3.5 shrink-0" />
      ) : (
        <Spinner aria-hidden="true" className="size-3.5 shrink-0" />
      )}
      {waiting ? null : (
        <span role="status" className="sr-only">
          {copy.agentWorking}
        </span>
      )}
      <span aria-hidden={!waiting || undefined}>
        {elapsed === null ? copy.workingNow : waiting ? copy.waited(elapsed) : copy.working(elapsed)}
      </span>
    </div>
  )
}

const FoldRow = memo(function FoldRow({
  turnId,
  label,
  expanded,
  replyText,
  replyAt,
  onToggle,
}: {
  turnId: string
  label: string
  expanded: boolean
  replyText: string | undefined
  replyAt: number | undefined
  onToggle: (turnId: string) => void
}) {
  const scrollRef = useContext(TimelineScrollContext)
  const toggle = () => {
    if (!expanded && scrollRef) {
      scrollRef.current.atBottomRef.current = false
      requestAnimationFrame(() => scrollRef.current.updatePosition())
    }
    onToggle(turnId)
  }
  return (
    <div className={HEAD_ROW}>
      <AgentMark />
      <MessageTime at={replyAt} />
      <Button
        variant="ghost"
        size="xs"
        aria-expanded={expanded}
        onClick={toggle}
        className="-mx-1 min-w-0 shrink px-1.5 font-normal text-muted-foreground text-xs sm:px-1.5 tabular-nums hover:text-foreground"
      >
        <span className="truncate">{label}</span>
        {expanded ? <ChevronDown /> : <ChevronRight />}
      </Button>
      {replyText === undefined ? null : (
        <CopyRawButton
          text={replyText}
          className="ms-auto opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100 group-has-[+div:hover]/row:opacity-100 [@media(hover:none)]:opacity-100"
        />
      )}
    </div>
  )
})

const CATEGORY_ICONS: Record<WorkCategory, ReactNode> = {
  command: <SquareTerminal />,
  read: <Eye />,
  edit: <SquarePen />,
  tool: <Wrench />,
  thinking: <Brain />,
}

const WorkGroup = memo(function WorkGroup({ row }: { row: Extract<TimelineRow, { kind: 'work' }> }) {
  useLanguage()
  const [open, setOpen] = useState(false)
  const items = row.rows.map(countedMemberItem).filter((item) => item !== null)
  const unapproved = row.rows.length - items.length
  const latest = row.live
    ? items.findLast((item) => (item.type === 'reasoning' ? item.streaming : item.status === 'running'))
    : undefined
  const categories = [...new Set(items.map(workCategory).filter((category) => category !== 'thinking'))]
  const live = latest ? liveWork(latest) : null
  const icon = latest ? (
    CATEGORY_ICONS[workCategory(latest)]
  ) : !items.length ? (
    <ShieldX />
  ) : categories.length === 1 ? (
    CATEGORY_ICONS[categories[0] as WorkCategory]
  ) : categories.length ? (
    <Hammer />
  ) : (
    <Brain />
  )
  const issues = [unapproved && items.length ? unapprovedLabel(unapproved) : '', live ? '' : workIssues(items)]
    .filter(Boolean)
    .join(' · ')
  const label = !items.length ? (
    unapprovedLabel(unapproved)
  ) : live ? (
    <>
      <Shimmer active>{live.label}</Shimmer>
      {live.detail ? (
        <span className="ms-2 text-muted-foreground">{live.code ? <Code>{live.detail}</Code> : live.detail}</span>
      ) : null}
    </>
  ) : (
    summarizeWork(items)
  )
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger
        render={
          <WorkLogButton
            icon={icon}
            label={label}
            trailing={
              <>
                {issues ? (
                  <span className="max-w-1/2 shrink-0 text-right text-foreground/75 text-xs">{issues}</span>
                ) : null}
                <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
                  <ChevronRight
                    className={cn(
                      'size-3 text-muted-foreground opacity-70 transition-transform duration-200',
                      open && 'rotate-90',
                    )}
                  />
                </span>
              </>
            }
          />
        }
      />
      <CollapsiblePanel>
        <WorkMembers members={row.rows} merge />
      </CollapsiblePanel>
    </Collapsible>
  )
})

type WorkMember = Extract<TimelineRow, { kind: 'work' }>['rows'][number]

function countedMemberItem(member: WorkMember) {
  const { entry, approval } = member
  return entry.kind === 'item' && isWorkItem(entry.item) && !unapprovedWork(entry.item, approval) ? entry.item : null
}

function MemberView({ member }: { member: WorkMember }) {
  if (member.entry.kind !== 'item') return null
  return (
    <ItemView
      item={member.entry.item}
      itemId={member.entry.itemId}
      approval={member.approval}
      resent={member.resent === true}
    />
  )
}

function WorkMembers({ members, merge = false }: { members: readonly WorkMember[]; merge?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col ps-2 @min-[28rem]/messages:ms-2.5 @min-[28rem]/messages:border-s">
      {merge
        ? mergeToolRuns(members, countedMemberItem).map((segment) =>
            segment.kind === 'step' ? (
              <MemberView key={segment.member.key} member={segment.member} />
            ) : (
              <ToolRun key={segment.members[0]?.key} members={segment.members} tools={segment.tools} />
            ),
          )
        : members.map((member) => <MemberView key={member.key} member={member} />)}
    </div>
  )
}

function ToolRun({
  members,
  tools,
}: {
  members: readonly WorkMember[]
  tools: readonly Extract<WorkItem, { type: 'tool' }>[]
}) {
  const [open, setOpen] = useState(false)
  const first = tools[0] as Extract<WorkItem, { type: 'tool' }>
  const subjects = runSubjects(tools)
  const issues = workIssues(tools)
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger
        render={
          <WorkLogButton
            data-tool-run
            icon={tools.some((tool) => tool.images?.length) ? <Images /> : <Wrench />}
            label={
              <Shimmer active={tools.some((tool) => tool.status === 'running')}>
                <span title={first.name}>{copyOf(threadTimelineCopy).toolRun(toolLabel(first), tools.length)}</span>
                {subjects ? <Subject text={subjects} /> : null}
              </Shimmer>
            }
            trailing={
              <>
                {issues ? <span className="shrink-0 text-muted-foreground/70 text-xs">{issues}</span> : null}
                <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
                  <ChevronRight
                    className={cn(
                      'size-3 text-muted-foreground opacity-70 transition-transform duration-200',
                      open && 'rotate-90',
                    )}
                  />
                </span>
              </>
            }
          />
        }
      />
      <CollapsiblePanel>
        <WorkMembers members={members} />
      </CollapsiblePanel>
    </Collapsible>
  )
}

type RowGroup = 'user' | 'reply' | 'work' | 'fold' | 'card'

function rowGroup(row: TimelineRow): RowGroup {
  if (row.kind !== 'entry') return row.kind
  const { entry } = row
  if (entry.kind === 'changes') return 'card'
  if (entry.kind === 'item') {
    if (entry.item.type === 'user') return 'user'
    if (entry.item.type === 'assistant') return 'reply'
    if (entry.item.type === 'plan' || entry.item.type === 'card') return 'card'
  }
  return 'work'
}

function rowSpacing(row: TimelineRow, next: TimelineRow | undefined) {
  if (!next) return undefined
  const group = rowGroup(row)
  const nextGroup = rowGroup(next)
  if (nextGroup === 'user') return group === 'user' ? 'pb-3' : 'pb-8 @max-[28rem]/messages:pb-6'
  if (group === 'user') return 'pb-4 @max-[28rem]/messages:pb-3'
  if (group === 'work') return nextGroup === 'work' ? undefined : 'pb-3'
  if (group === 'fold') return 'pb-1.5'
  return nextGroup === 'work' ? 'pb-2' : 'pb-3'
}

function inProcess(row: TimelineRow) {
  return row.kind !== 'fold' && row.process === true
}

type TimelineProps = {
  rows: TimelineRow[]
  responding: ReadonlySet<string>
  undoableTurn: string | null
  continueTurn: string | null
  recoveryTurn?: string
  running: boolean
  onRespond: RespondHandler
  onToggleTurn: (turnId: string) => void
  onContinue: () => void
  onStopRetry: (entry: TurnEntry) => void
}

const FIRST_ROWS = 40

function useFirstRows(rows: readonly TimelineRow[]) {
  const scrollRef = useContext(TimelineScrollContext)
  const root = useRef<HTMLDivElement>(null)
  const [firstKey] = useState(() => (rows.length > FIRST_ROWS ? rows.at(-FIRST_ROWS)?.key : undefined))
  const [whole, setWhole] = useState(firstKey === undefined)
  const restored = useRef(whole)
  const start = whole
    ? 0
    : Math.max(
        0,
        rows.findIndex((row) => row.key === firstKey),
      )
  useLayoutEffect(() => {
    const element = root.current
    if (!element || restored.current) return
    if (!whole) {
      element.style.overflowAnchor = 'none'
      startTransition(() => setWhole(true))
      return
    }
    restored.current = true
    const first = [...element.children].find((child) => child.getAttribute('data-row') === firstKey)
    if (first) scrollRef?.current.shift(first.getBoundingClientRect().top - element.getBoundingClientRect().top)
    requestAnimationFrame(() => {
      element.style.overflowAnchor = ''
    })
  }, [whole, firstKey, scrollRef])
  return { root, start }
}

export const ThreadTimeline = memo(function ThreadTimeline(props: TimelineProps) {
  useLanguage()
  const { rows } = props
  const { root, start } = useFirstRows(rows)
  return (
    <div ref={root} className="@container/messages flex min-w-0 flex-col *:isolate">
      {rows.slice(start).map((row, offset) => (
        <div
          key={row.key}
          data-row={row.key}
          data-entry-key={row.kind === 'entry' ? row.key : undefined}
          className={cn(
            row.kind === 'fold' && 'group/row',
            inProcess(row) && 'border-s ps-2 @min-[28rem]/messages:ms-1.5 @min-[28rem]/messages:ps-3.5',
            rowSpacing(row, rows[start + offset + 1]),
          )}
        >
          {renderRow(row, props)}
        </div>
      ))}
    </div>
  )
})

function renderRow(
  row: TimelineRow,
  {
    responding,
    undoableTurn,
    continueTurn,
    recoveryTurn,
    running,
    onRespond,
    onToggleTurn,
    onContinue,
    onStopRetry,
  }: TimelineProps,
) {
  if (row.kind === 'fold')
    return (
      <FoldRow
        turnId={row.turnId}
        label={foldLabel(row)}
        expanded={row.expanded}
        replyText={row.reply?.text}
        replyAt={row.reply?.at}
        onToggle={onToggleTurn}
      />
    )
  if (row.kind === 'work') return <WorkGroup row={row} />
  const { entry } = row
  switch (entry.kind) {
    case 'item':
      return (
        <ItemView
          at={entry.at}
          item={entry.item}
          itemId={entry.itemId}
          approval={row.approval}
          resent={row.resent === true}
          head={row.head}
        />
      )
    case 'approval':
      return entry.resolution ? (
        <ResolvedApproval entry={entry} />
      ) : (
        <PendingApproval entry={entry} responding={responding.has(entry.approvalId)} onRespond={onRespond} />
      )
    case 'changes':
      return <TurnChanges entry={entry} undoable={entry.turnId === undoableTurn} running={running} />
    case 'undone':
      return <Notice tone="info">{undoneNotice(entry.paths.length, entry.plugins, entry.kept)}</Notice>
    case 'turn':
      return (
        <TurnRowView
          entry={entry}
          canContinue={entry.turnId === continueTurn}
          recover={entry.turnId === recoveryTurn}
          onContinue={onContinue}
          onStopRetry={onStopRetry}
        />
      )
  }
}

function TurnRowView({
  entry,
  canContinue,
  recover,
  onContinue,
  onStopRetry,
}: {
  entry: TurnEntry
  canContinue: boolean
  recover: boolean
  onContinue: () => void
  onStopRetry: (entry: TurnEntry) => void
}) {
  const { event } = entry
  switch (event.type) {
    case 'interrupted':
      return <Notice tone="info">{stoppedLabel([event.reason])}</Notice>
    case 'retrying':
      return <RetryingRow key={entry.seq} event={event} at={entry.at} onStopRetry={() => onStopRetry(entry)} />
    case 'completed':
      return event.failure ? (
        <RecoveredRow error={event.error ?? ''} failure={event.failure} retries={event.retries ?? 0} />
      ) : null
    case 'failed': {
      const action = event.failure?.action ?? null
      const continuable =
        canContinue && !event.failure?.recoveryFailed && (recover || event.failure?.kind !== 'contextWindow')
      return (
        <Notice tone="error">
          <ErrorText text={failureText(event.error, event.failure, event.retries, recover)} />
          {event.failure ? null : <CodexErrorAction text={event.error} />}
          {action || continuable ? (
            <span className="mt-1.5 flex flex-wrap gap-2">
              {action ? <FailureActionButton action={action} /> : null}
              {continuable ? (
                <Button size="xs" variant="outline" onClick={onContinue} data-turn-continue>
                  {recover ? copyOf(errorTextCopy).recover : copyOf(errorTextCopy).continue}
                </Button>
              ) : null}
            </span>
          ) : null}
        </Notice>
      )
    }
  }
}

function RetryingRow({
  event,
  at,
  onStopRetry,
}: {
  event: Extract<TurnRow, { type: 'retrying' }>
  at: number
  onStopRetry: () => void
}) {
  const copy = useCopy(errorTextCopy)
  const { idleHistory } = useContext(ChatAccessContext)
  const waiting = event.waiting && !idleHistory
  const now = useNow(waiting)
  const Icon = idleHistory ? Info : Spinner
  const seconds = Math.max(0, Math.ceil((at + event.delayMs - now) / 1000))
  return (
    <WorkLogRow
      wrapLabel
      data-turn-retrying={!idleHistory || undefined}
      icon={<Icon className="size-3.5 text-muted-foreground" aria-hidden="true" />}
      label={
        <span className="block text-muted-foreground">
          {idleHistory
            ? copy.retryHistory(event)
            : waiting
              ? copy.retryIn(seconds, event.attempt, event.max)
              : copy.retrying(event.attempt, event.max)}
          <ErrorDetail detail={failureDetail(event.error, event.failure, event.attempt - 1)} />
        </span>
      }
      trailing={
        waiting ? (
          <Button size="xs" variant="ghost" onClick={onStopRetry} data-turn-stop-retry>
            {copy.stopRetry}
          </Button>
        ) : null
      }
    />
  )
}

function RecoveredRow({ error, failure, retries }: { error: string; failure: AgentFailure; retries: number }) {
  const copy = useCopy(errorTextCopy)
  return (
    <WorkLogRow
      wrapLabel
      data-turn-recovered
      icon={<Info className="size-3.5 text-muted-foreground" />}
      label={
        <span className="block text-muted-foreground text-xs">
          {copy.recovered(retries)}
          <ErrorDetail detail={failureDetail(error, failure, retries)} />
        </span>
      }
    />
  )
}
