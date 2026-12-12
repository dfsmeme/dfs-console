import { bothOf, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import { Alert, AlertAction, AlertDescription } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@dfs/ui/components/ui/collapsible'
import {
  ComposerActionGroup,
  ComposerActions,
  Composer as ComposerFrame,
  ComposerInput,
  ComposerSubmit,
  type ComposerValue,
  getComposerText,
} from '@dfs/ui/components/ui/composer'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { isFileDrag } from '@dfs/ui/lib/file-drop-guard'
import { cn } from '@dfs/ui/lib/utils'
import {
  ArrowUp,
  ChevronRight,
  CircleHelp,
  CircleSlash,
  CornerDownRight,
  Info,
  Paperclip,
  RotateCw,
  ShieldAlert,
  ShieldX,
  Square,
  TriangleAlert,
} from 'lucide-react'
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  type ApprovalDraft,
  type ApprovalKind,
  type ApprovalOutcome,
  approvalChanged,
  type ComposerMode,
  canSubmit,
  composerMode,
  type HeldOutcome,
  heldOutcome,
  initialApprovalDraft,
  textChanged,
} from '@/lib/composer-mode'
import { splitTransfer } from '@/lib/file-drop'
import { insertText } from '@/lib/file-paths'
import {
  addHandoff,
  composerAddition,
  HANDOFF_LIMIT_MESSAGE,
  type HandoffDraft,
  handoffDraft,
  isHandoffCompose,
  type Outgoing,
  outgoingMessage,
  removeDraftLine,
  textAfterSend,
} from '@/lib/handoff'
import { modelCapabilities, type PickerChoice, traitsForNewChoice } from '@/lib/model-picker'
import { navigate } from '@/lib/router'
import { providerSectionId, settingsPath } from '@/lib/settings-sections'
import { appendComposerText, type ViewCompose } from '@/lib/view-bridge'
import type { ShownContext } from '@/lib/view-context'
import type { ApprovalDecision, ComposerDefaults, ProviderStatus, ThreadSummary } from '../../../../shared/api'
import { composerCopy } from '../../copy/components/chat/composer'
import { fileReceiverCopy } from '../../copy/components/chat/file-receiver'
import { useCopy } from '../../lib/language'
import { ComposerCards } from './composer-cards'
import { FOOTER_FITS, footerOverflows, nextFooterFit, shouldUseCompactComposerFooter } from './composer-footer-layout'
import { ComposerPermissionModeControl } from './composer-permissions'
import { modelLabel, ProviderModelPicker } from './provider-model-picker'
import { type FileTarget, useFileReceiver } from './use-file-receiver'

export type ComposeTarget = (compose: ViewCompose) => void

let cardCount = 0

function nextCardKey() {
  cardCount += 1
  return `card-${cardCount}`
}

function useComposeTarget(
  target: RefObject<ComposeTarget | null> | undefined,
  setText: (update: (current: string) => string) => void,
  addCard: (card: HandoffDraft) => boolean,
) {
  const textarea = useRef<HTMLTextAreaElement>(null)
  const [focusRequest, setFocusRequest] = useState(0)

  useEffect(() => {
    if (!target) return
    const compose: ComposeTarget = (params) => {
      setFocusRequest((count) => count + 1)
      if (isHandoffCompose(params) && !addCard(handoffDraft(params, nextCardKey()))) {
        throw new Error(HANDOFF_LIMIT_MESSAGE())
      }
      const addition = composerAddition(params)
      if (addition) setText((current) => appendComposerText(current, addition))
    }
    target.current = compose
    return () => {
      if (target.current === compose) target.current = null
    }
  }, [target, setText, addCard])

  useEffect(() => {
    if (!focusRequest) return
    const frame = requestAnimationFrame(() => {
      const element = textarea.current
      if (!element) return
      element.focus()
      element.setSelectionRange(element.value.length, element.value.length)
      element.scrollTop = element.scrollHeight
    })
    return () => cancelAnimationFrame(frame)
  }, [focusRequest])

  return textarea
}

export type ComposerChoice = PickerChoice

export function initialChoice(defaults: ComposerDefaults, providers: ProviderStatus[]): ComposerChoice {
  const preferred = providers.find((candidate) => candidate.id === defaults.provider)
  const provider =
    preferred?.enabled === false
      ? (providers.find((candidate) => candidate.enabled)?.id ?? defaults.provider)
      : defaults.provider
  const status = providers.find((candidate) => candidate.id === provider)
  const remembered = defaults.models[provider]
  const model =
    remembered && (!status?.models.length || status.models.some((candidate) => candidate.id === remembered))
      ? remembered
      : (status?.defaultModel ?? remembered ?? '')
  return {
    provider,
    model,
    permissionMode: defaults.permissionMode,
    ...traitsForNewChoice(modelCapabilities(providers, provider, model), defaults.efforts?.[provider]),
  }
}

function useFooterWidth() {
  const ref = useRef<HTMLFormElement>(null)
  const [width, setWidth] = useState<number | null>(null)
  useLayoutEffect(() => {
    const form = ref.current
    if (!form) return
    const measure = () => setWidth(form.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(form)
    return () => observer.disconnect()
  }, [])
  return {
    ref,
    compact: width === null || shouldUseCompactComposerFooter(width),
  }
}

function useFooterFit(content: string) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState<number | null>(null)
  const key = `${content}|${width}`
  const [state, setState] = useState({ key, index: 0 })
  const index = state.key === key ? state.index : 0

  useLayoutEffect(() => {
    const group = ref.current
    if (!group) return
    const observer = new ResizeObserver(() => setWidth(Math.round(group.clientWidth)))
    observer.observe(group)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    const group = ref.current
    if (!group) return
    const widths = [...group.children].map((child) => child.getBoundingClientRect().width)
    const gap = Number.parseFloat(getComputedStyle(group).columnGap) || 0
    const next = nextFooterFit(index, footerOverflows(group.clientWidth, widths, gap))
    if (next !== state.index || state.key !== key) setState({ key, index: next })
  }, [key, index, state])

  return { ref, fit: FOOTER_FITS[index] ?? FOOTER_FITS[0] }
}

function StopButton({ onStop }: { onStop: () => Promise<void> }) {
  const copy = useCopy(composerCopy)

  const [stopping, setStopping] = useState(false)
  return (
    <Button
      variant="destructive"
      size="icon-sm"
      className="rounded-full before:rounded-full"
      loading={stopping}
      title={stopping ? copy.stopping : copy.stopTurnEsc}
      aria-label={stopping ? copy.stoppingShort : copy.stopTurn}
      onClick={() => {
        setStopping(true)
        void onStop().finally(() => setStopping(false))
      }}
    >
      <Square className="size-3 fill-current" />
    </Button>
  )
}

function ComposerAlert({
  icon,
  action,
  children,
  variant = 'warning',
}: {
  icon: ReactNode
  action?: ReactNode
  children: ReactNode
  variant?: 'warning' | 'info'
}) {
  return (
    <Alert variant={variant} className="mx-auto mb-2 w-full max-w-(--chat-content-max-width) px-3 py-2 text-xs">
      {icon}
      <AlertDescription className="text-foreground leading-relaxed">{children}</AlertDescription>
      <AlertAction>{action}</AlertAction>
    </Alert>
  )
}

function ProviderProblem({
  status,
  refreshing,
  onRefresh,
}: {
  status: ProviderStatus
  refreshing: boolean
  onRefresh: () => void
}) {
  const copy = useCopy(composerCopy)

  return (
    <ComposerAlert
      icon={<TriangleAlert />}
      action={
        <>
          {status.problemAction === 'settings' ? (
            <Button size="xs" variant="outline" onClick={() => navigate(settingsPath(providerSectionId(status.id)))}>
              {copy.goSettings}
            </Button>
          ) : null}
          <Button size="xs" variant="outline" onClick={onRefresh} disabled={refreshing}>
            <RotateCw className={refreshing ? 'animate-spin' : undefined} />
            {copy.recheck}
          </Button>
        </>
      }
    >
      {status.problem}
    </ComposerAlert>
  )
}

function ProviderPreparing({ status }: { status: ProviderStatus }) {
  return (
    <ComposerAlert variant="info" icon={<Spinner aria-hidden="true" />}>
      <span data-provider-preparing>{status.preparing}</span>
    </ComposerAlert>
  )
}

function ProviderDisabled({ status, inThread }: { status: ProviderStatus; inThread: boolean }) {
  const copy = useCopy(composerCopy)

  return (
    <ComposerAlert
      icon={<CircleSlash />}
      action={
        <Button size="xs" variant="outline" onClick={() => navigate(settingsPath(providerSectionId(status.id)))}>
          {copy.goSettings}
        </Button>
      }
    >
      {inThread ? copy.disabledCantSend(status.name) : copy.disabled(status.name)}
    </ComposerAlert>
  )
}

function ModeBanner({ tone, children }: { tone: 'warning' | 'muted'; children: ReactNode }) {
  return (
    <div
      data-composer-banner
      data-composer-select
      className={cn(
        'flex cursor-auto items-start gap-2 break-keep wrap-break-word rounded-t-[calc(var(--radius-xl)-1px)] border-b px-3.5 py-2 text-xs leading-relaxed',
        tone === 'warning' ? 'border-warning/24 bg-warning/8' : 'bg-muted',
      )}
    >
      {children}
    </div>
  )
}

function QuestionBanner() {
  const copy = useCopy(composerCopy)

  return (
    <ModeBanner tone="muted">
      <CircleHelp aria-hidden className="mt-0.5 size-3.5 shrink-0 text-info-foreground" />
      <p className="min-w-0 flex-1">
        {copy.sendWill}
        <strong className="font-medium text-foreground">{copy.skipQuestions}</strong>
      </p>
    </ModeBanner>
  )
}

function ApprovalBanner({
  mode,
  busy,
  onDecline,
  onHold,
  onRelease,
}: {
  mode: ComposerMode
  busy: boolean
  onDecline: () => void
  onHold: () => void
  onRelease: () => void
}) {
  const copy = useCopy(composerCopy)

  if (mode === 'decline') {
    return (
      <ModeBanner tone="warning">
        <ShieldAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning-foreground" />
        <p className="min-w-0 flex-1">
          {copy.sendWill}
          <strong className="font-medium text-foreground">{copy.declineStep}</strong>
        </p>
      </ModeBanner>
    )
  }
  if (mode === 'held') {
    return (
      <ModeBanner tone="muted">
        <CornerDownRight aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
        <p className="min-w-0 flex-1 text-muted-foreground">{copy.steerAfterApprove}</p>
        <Button size="xs" variant="ghost" className="-my-0.5 shrink-0" onClick={onRelease}>
          {copy.choose}
        </Button>
      </ModeBanner>
    )
  }
  return (
    <ModeBanner tone="warning">
      <ShieldAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning-foreground" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p>{copy.writtenBefore}</p>
        <div className="flex flex-wrap gap-1.5">
          <Button size="xs" variant="destructive-outline" disabled={busy} onClick={onDecline}>
            <ShieldX />
            {copy.declineSend}
          </Button>
          <Button size="xs" variant="outline" disabled={busy} onClick={onHold}>
            {copy.hold}
          </Button>
        </div>
      </div>
    </ModeBanner>
  )
}

function ViewContextLine({ context }: { context: ShownContext }) {
  const copy = useCopy(composerCopy)

  return (
    <Collapsible
      data-testid="composer-view-context"
      data-composer-select
      className="cursor-auto border-b px-3.5 py-1.5 text-muted-foreground text-xs"
    >
      <CollapsibleTrigger className="group/context flex w-full cursor-pointer items-start gap-1.5 rounded-sm text-start outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
        <Info aria-hidden className="mt-0.5 size-3 shrink-0" />
        <span className="min-w-0 flex-1 break-keep wrap-break-word">
          {copy.contextPrefix}
          {context.summary}
        </span>
        <ChevronRight
          aria-hidden
          className="mt-0.5 size-3 shrink-0 transition-transform group-data-panel-open/context:rotate-90"
        />
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-muted p-2 font-mono text-[11px] leading-relaxed">
          {context.text}
        </pre>
      </CollapsiblePanel>
    </Collapsible>
  )
}

const SNIPPET_MAX = 60

export function draftSnippet(text: string, cardTitle: string) {
  const line =
    text
      .split('\n')
      .find((each) => each.trim())
      ?.trim() ?? cardTitle.trim()
  return line.length > SNIPPET_MAX ? line.slice(0, SNIPPET_MAX) : line
}

function placeholderFor(mode: ComposerMode, cards: HandoffDraft[], inThread: boolean, question: boolean) {
  if (mode === 'decline') return question ? copyOf(composerCopy).phSkip : copyOf(composerCopy).phDecline
  if (cards.some((card) => card.pick)) return copyOf(composerCopy).phRequest
  if (cards.length) return copyOf(composerCopy).phNote
  if (mode === 'steer') return copyOf(composerCopy).phSteer
  return inThread ? copyOf(composerCopy).phContinue : copyOf(composerCopy).phTask
}

const HELD_NOTICES: Record<Exclude<HeldOutcome, 'wait'>, LocalizedText> = {
  send: bothOf(composerCopy, 'heldSent'),
  declined: bothOf(composerCopy, 'heldDeclined'),
  ended: bothOf(composerCopy, 'heldEnded'),
}

const NOTICE_MS = 8000

function useNotice() {
  const [notice, setNotice] = useState<{ text: string } | null>(null)
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), NOTICE_MS)
    return () => clearTimeout(timer)
  }, [notice])
  const show = useCallback((text: string) => setNotice({ text }), [])
  return [notice?.text ?? null, show] as const
}

function ComposerNotice({ text }: { text: string }) {
  return (
    <p
      role="status"
      data-composer-notice
      className="mx-auto mb-1.5 flex w-full max-w-(--chat-content-max-width) items-center gap-1.5 text-muted-foreground text-xs"
    >
      <CornerDownRight aria-hidden className="size-3.5 shrink-0" />
      <span className="min-w-0 truncate">{text}</span>
    </p>
  )
}

export function Composer({
  thread,
  choice,
  providers,
  running,
  approvalId,
  approvalKind = null,
  approvalOutcomes,
  onChoice,
  onSend,
  onDecline,
  onStop,
  onRefreshProviders,
  refreshing,
  composeTarget,
  viewContext = null,
  onContent,
  mini = false,
  projectId = null,
  fileTarget,
  dropActive = false,
  takeText,
}: {
  thread: ThreadSummary | null
  choice: ComposerChoice | null
  providers: ProviderStatus[] | null
  running: boolean
  approvalId: string | null
  approvalKind?: ApprovalKind | null
  approvalOutcomes: Readonly<Record<string, ApprovalDecision | 'expired'>>
  onChoice: (choice: Partial<ComposerChoice>) => void
  onSend: (outgoing: Outgoing) => Promise<boolean>
  onDecline: (text: string) => Promise<boolean>
  onStop: () => Promise<void>
  onRefreshProviders: () => void
  refreshing: boolean
  composeTarget?: RefObject<ComposeTarget | null>
  viewContext?: ShownContext | null
  onContent?: (content: { text: boolean; cards: number; snippet: string }) => void
  mini?: boolean
  projectId?: string | null
  fileTarget?: RefObject<FileTarget | null>
  dropActive?: boolean
  takeText?: RefObject<(() => string) | null>
}) {
  const copy = useCopy(composerCopy)
  const fileCopy = useCopy(fileReceiverCopy)

  const [text, setText] = useState('')
  const [cards, setCards] = useState<HandoffDraft[]>([])
  const cardsRef = useRef(cards)
  cardsRef.current = cards
  const [draft, setDraft] = useState<ApprovalDraft>(() => initialApprovalDraft(approvalId))
  const [notice, showNotice] = useNotice()
  const addCard = useCallback((card: HandoffDraft) => {
    const next = addHandoff(cardsRef.current, card)
    if (!next) return false
    cardsRef.current = next
    setCards(next)
    return true
  }, [])
  const textareaRef = useComposeTarget(composeTarget, setText, addCard)
  const textRef = useRef(text)
  textRef.current = text
  useEffect(() => {
    if (!takeText) return
    const take = () => {
      const taken = textRef.current
      setText('')
      return taken
    }
    takeText.current = take
    return () => {
      if (takeText.current === take) takeText.current = null
    }
  }, [takeText])
  const caret = useRef<number | null>(null)
  const insertPaths = useCallback(
    (addition: string) => {
      const element = textareaRef.current
      const current = element?.value ?? ''
      const focused = element !== null && document.activeElement === element
      const start = focused ? element.selectionStart : current.length
      const end = focused ? element.selectionEnd : current.length
      const next = insertText(current, start, end, addition)
      caret.current = next.caret
      setText(next.text)
      setDraft((draft) => textChanged(draft, next.text.trim().length > 0))
    },
    [textareaRef],
  )
  const files = useFileReceiver({ projectId, thread, cardsRef, addCard, insertText: insertPaths })
  const picker = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    const at = caret.current
    const element = textareaRef.current
    if (at === null || !element || element.value.length < at) return
    caret.current = null
    element.focus()
    element.setSelectionRange(at, at)
  })
  useEffect(() => {
    if (!fileTarget) return
    const receive = files.receive
    fileTarget.current = receive
    return () => {
      if (fileTarget.current === receive) fileTarget.current = null
    }
  }, [fileTarget, files.receive])
  const pasteFiles = (event: ClipboardEvent<HTMLElement>) => {
    const data = event.clipboardData
    if (!isFileDrag(data.types) || !data.files.length) return
    if (data.types.includes('text/html') && data.getData('text/plain')) return
    event.preventDefault()
    files.receive(splitTransfer(data))
  }
  const [sending, setSending] = useState(false)
  const { ref: formRef, compact } = useFooterWidth()
  const status = providers?.find((provider) => provider.id === choice?.provider)
  const disabled = status?.enabled === false
  const ready = Boolean(!disabled && status?.installed && status.loggedIn && choice?.model)
  const hasText = text.trim().length > 0
  const onContentRef = useRef(onContent)
  onContentRef.current = onContent
  const snippet = draftSnippet(text, cards[0]?.title ?? '')
  useEffect(() => {
    onContentRef.current?.({ text: hasText, cards: cards.length, snippet })
  }, [hasText, cards.length, snippet])
  const outcomeOf = (id: string | null): ApprovalOutcome => (id ? (approvalOutcomes[id] ?? null) : null)
  const live = approvalChanged(draft, approvalId, hasText, outcomeOf(draft.approvalId))
  const mode = composerMode(live, running, approvalKind)
  const question = approvalKind === 'question' && mode === 'decline'
  const submittable =
    canSubmit(mode, { ready, sending, hasText, hasCard: cards.length > 0 }) && files.uploads.length === 0
  const size = compact ? 'xs' : 'sm'

  const deliver = async (outgoing: Outgoing, sentText: string, sentCards: HandoffDraft[]) => {
    setSending(true)
    const sent = await onSend(outgoing).finally(() => setSending(false))
    if (!sent) return false
    setText((current) => textAfterSend(current, sentText))
    const sentKeys = new Set(sentCards.map((card) => card.key))
    setCards((current) => {
      const next = current.filter((card) => !sentKeys.has(card.key))
      cardsRef.current = next
      return next
    })
    return true
  }

  const decline = async () => {
    setSending(true)
    const declined = await onDecline(text.trim()).finally(() => setSending(false))
    if (declined) setText('')
  }

  const latest = useRef({ text, cards, deliver })
  latest.current = { text, cards, deliver }

  useEffect(() => {
    if (draft.approvalId === approvalId) return
    const outcome = draft.approvalId ? (approvalOutcomes[draft.approvalId] ?? null) : null
    const held = heldOutcome(draft, approvalId, running, outcome)
    if (held === 'send') {
      const { text: heldText, cards: heldCards, deliver: send } = latest.current
      const outgoing = outgoingMessage(heldCards, heldText)
      if (outgoing) {
        void send(outgoing, heldText, heldCards).then((sent) => {
          if (sent) showNotice(localized(HELD_NOTICES.send))
        })
      }
    } else if (held === 'declined' || held === 'ended') {
      showNotice(localized(HELD_NOTICES[held]))
    }
    setDraft(approvalChanged(draft, approvalId, hasText, outcome))
  }, [draft, approvalId, running, hasText, approvalOutcomes, showNotice])

  const changeText = (value: string) => {
    setText(value)
    setDraft((current) => textChanged(current, value.trim().length > 0))
  }

  const removeCard = (card: HandoffDraft) => {
    const next = cards.filter((candidate) => candidate.key !== card.key)
    cardsRef.current = next
    setCards(next)
    if (card.draft) changeText(removeDraftLine(text, card.draft))
  }

  const submit = async () => {
    if (!submittable) return
    if (mode === 'decline') {
      await decline()
      return
    }
    const outgoing = outgoingMessage(cards, text)
    if (outgoing) await deliver(outgoing, text, cards)
  }

  const stop = () => {
    setDraft((current) => ({ ...current, held: false }))
    return onStop()
  }

  const value = useMemo<ComposerValue>(() => (text ? [{ type: 'text', text }] : []), [text])
  const approvalMode = mode === 'decline' || mode === 'choose' || mode === 'held'
  const footer = useFooterFit(
    choice
      ? [
          modelLabel(providers, choice.provider, choice.model),
          choice.effort,
          choice.fast,
          choice.ultracode,
          choice.permissionMode,
          size,
          mode,
          providers ? 'listed' : 'pending',
        ].join('|')
      : 'loading',
  )
  const sendTitle = mode === 'steer' ? copy.steerEnter : copy.sendEnter
  const hasSubmit = question || mode === 'decline' || mode === 'send' || mode === 'steer'
  const submitShown = hasSubmit && !(running && !hasText && cards.length === 0)
  const stopShown = running && !submitShown
  const stopOnEscape = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || !running || event.defaultPrevented || event.nativeEvent.isComposing) return
    event.preventDefault()
    void stop()
  }

  return (
    <div className={cn('shrink-0', !mini && 'px-4 pb-3')} data-composer-mini={mini || undefined}>
      {status && disabled ? (
        <ProviderDisabled status={status} inThread={thread !== null} />
      ) : status?.preparing ? (
        <ProviderPreparing status={status} />
      ) : status && !ready && status.problem ? (
        <ProviderProblem status={status} refreshing={refreshing} onRefresh={onRefreshProviders} />
      ) : null}
      {notice ? <ComposerNotice text={notice} /> : null}
      <ComposerFrame
        ref={formRef}
        value={value}
        onValueChange={(next) => changeText(getComposerText(next))}
        onSubmit={() => void submit()}
        submitOnEnter="desktop"
        submitDisabled={!submittable}
        allowEmpty={cards.length > 0 && mode !== 'decline'}
        data-composer-mode={mode}
        layout={mini && !question && !approvalMode && !cards.length && !viewContext ? 'adaptive' : 'stacked'}
        className={cn(
          'mx-auto w-full bg-card',
          mini
            ? 'max-w-none shadow-lg/8 [--composer-min-rows:1] md:[--composer-min-rows:1] md:[--composer-max-rows:6]'
            : 'max-w-(--chat-content-max-width)',
          cards.length > 0 && '[--composer-min-rows:1] md:[--composer-min-rows:1]',
          dropActive && 'ring-2 ring-primary/40',
        )}
      >
        {question ? (
          <QuestionBanner />
        ) : approvalMode ? (
          <ApprovalBanner
            mode={mode}
            busy={sending}
            onDecline={() => void decline()}
            onHold={() =>
              setDraft((current) => ({
                ...approvalChanged(current, approvalId, true, outcomeOf(current.approvalId)),
                held: true,
              }))
            }
            onRelease={() => setDraft((current) => ({ ...current, held: false }))}
          />
        ) : null}
        {cards.length || files.uploads.length ? (
          <ComposerCards cards={cards} uploads={files.uploads} onRemove={removeCard} onCancelUpload={files.cancel} />
        ) : null}
        {viewContext ? <ViewContextLine context={viewContext} /> : null}
        <ComposerInput
          aria-label={thread ? copy.inputLabelOf(thread.title) : copy.inputLabel}
          placeholder={placeholderFor(mode, cards, thread !== null, question)}
          onKeyDown={stopOnEscape}
          onPaste={pasteFiles}
          className="leading-relaxed"
          render={<textarea ref={textareaRef} />}
        />
        <ComposerActions>
          <ComposerActionGroup align="end" className="min-w-0 flex-1 flex-nowrap gap-2">
            <Button
              type="button"
              variant="ghost"
              size={compact ? 'icon-xs' : 'icon-sm'}
              title={fileCopy.addFile}
              aria-label={fileCopy.addFile}
              onClick={() => picker.current?.click()}
              className={cn('shrink-0 text-muted-foreground', mini && 'hidden')}
              data-add-file
            >
              <Paperclip />
            </Button>
            <input
              ref={picker}
              type="file"
              multiple
              hidden
              tabIndex={-1}
              onChange={(event) => {
                const chosen = Array.from(event.currentTarget.files ?? [])
                event.currentTarget.value = ''
                if (chosen.length) files.receive({ files: chosen, folders: [] })
              }}
            />
            <div
              ref={footer.ref}
              className={cn('flex min-w-0 flex-1 items-center justify-end gap-0.5', mini && 'hidden')}
            >
              {choice ? (
                <>
                  <ProviderModelPicker
                    choice={choice}
                    providers={providers}
                    lockedProvider={thread?.provider ?? null}
                    size={size}
                    labelLevel={footer.fit.model}
                    onChoice={onChoice}
                  />
                  <ComposerPermissionModeControl
                    size={size}
                    iconOnly={footer.fit.permission === 'icon'}
                    permissionMode={choice.permissionMode}
                    provider={choice.provider}
                    onPermissionModeChange={(permissionMode) => onChoice({ permissionMode })}
                  />
                </>
              ) : (
                <span className="flex items-center gap-1.5 px-2 text-muted-foreground text-xs">
                  <Spinner className="size-3.5" aria-hidden="true" />
                  {copy.checking}
                </span>
              )}
            </div>
            <div className={cn('flex shrink-0 items-center', compact ? 'gap-1.5' : 'gap-2')}>
              {stopShown ? <StopButton onStop={stop} /> : null}
              {!submitShown ? null : question ? (
                <ComposerSubmit
                  aria-label={copy.skipAndSend}
                  render={
                    <Button
                      variant="outline"
                      size="sm"
                      loading={sending}
                      className="rounded-full before:rounded-full"
                    />
                  }
                >
                  <ArrowUp />
                  {copy.skipShort}
                </ComposerSubmit>
              ) : mode === 'decline' ? (
                <ComposerSubmit
                  aria-label={copy.declineExplain}
                  render={
                    <Button
                      variant="destructive-outline"
                      size="sm"
                      loading={sending}
                      className="rounded-full before:rounded-full"
                    />
                  }
                >
                  <ShieldX />
                  {copy.declineShort}
                </ComposerSubmit>
              ) : mode === 'send' || mode === 'steer' ? (
                <ComposerSubmit
                  title={sendTitle}
                  aria-label={mode === 'steer' ? copy.steer : copy.send}
                  render={<Button size="icon-sm" loading={sending} className="rounded-full before:rounded-full" />}
                >
                  {mode === 'steer' ? <CornerDownRight /> : <ArrowUp />}
                </ComposerSubmit>
              ) : null}
            </div>
          </ComposerActionGroup>
        </ComposerActions>
      </ComposerFrame>
    </div>
  )
}
