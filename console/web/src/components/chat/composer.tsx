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
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { isFileDrag } from '@dfs/ui/lib/file-drop-guard'
import { reviewId } from '@dfs/ui/lib/review-entry'
import { cn } from '@dfs/ui/lib/utils'
import {
  ArrowUp,
  AtSign,
  ChevronRight,
  CircleHelp,
  CircleSlash,
  CornerDownRight,
  Info,
  Paperclip,
  Plus,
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
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Kbd } from '@/components/key-hint'
import { ChatAccessContext } from '@/lib/chat-access'
import { CHAT_COLUMN } from '@/lib/chat-column'
import { CiteContext } from '@/lib/citation'
import {
  type ApprovalDraft,
  type ApprovalKind,
  approvalChanged,
  type ComposerMode,
  canSubmit,
  composerMode,
  draftForGrant,
  type HeldOutcome,
  heldOutcome,
  initialApprovalDraft,
  type PredictionTurn,
} from '@/lib/composer-mode'
import { splitTransfer } from '@/lib/file-drop'
import { insertText } from '@/lib/file-paths'
import {
  composerAddition,
  HANDOFF_LIMIT_MESSAGE,
  type HandoffDraft,
  handoffDraft,
  isHandoffCompose,
  type Outgoing,
  outgoingMessage,
  removeDraftLine,
} from '@/lib/handoff'
import { modelCapabilities, type PickerChoice, traitsForNewChoice } from '@/lib/model-picker'
import type { SendGrant } from '@/lib/projects'
import { useProviderPreferences } from '@/lib/providers'
import { planNotes } from '@/lib/review'
import { navigate } from '@/lib/router'
import { providerSectionId, settingsPath } from '@/lib/settings-sections'
import type { ThreadState } from '@/lib/thread-state'
import { useTransfers } from '@/lib/transfers'
import type { Reviews } from '@/lib/use-reviews'
import { appendComposerText, type ViewCompose } from '@/lib/view-bridge'
import type { ShownContext } from '@/lib/view-context'
import {
  AGY_DEFAULT_MODEL,
  type ComposerDefaults,
  canSendToProvider,
  PROVIDERS_SECTION,
  type ProviderStatus,
  type ThreadSummary,
} from '../../../../shared/api'
import { composerCopy } from '../../copy/components/chat/composer'
import { fileReceiverCopy } from '../../copy/components/chat/file-receiver'
import { useCopy, useLanguage } from '../../lib/language'
import { ComposerCards } from './composer-cards'
import { FOOTER_FITS, footerOverflows, nextFooterFit, shouldUseCompactComposerFooter } from './composer-footer-layout'
import { ComposerPermissionModeControl } from './composer-permissions'
import { modelLabel, ProviderModelPicker } from './provider-model-picker'
import { ReviewList } from './review-list'
import { TransferList } from './transfer-list'
import { type FileTarget, useFileReceiver } from './use-file-receiver'
import { usePrediction } from './use-prediction'

export type ComposeTarget = (compose: ViewCompose) => Promise<void>

function useComposeTarget(
  target: RefObject<ComposeTarget | null> | undefined,
  setText: (update: (current: string) => string) => void,
  addCard: (card: HandoffDraft) => Promise<boolean>,
) {
  const textarea = useRef<HTMLTextAreaElement>(null)
  const [focusRequest, setFocusRequest] = useState<{ append: boolean } | null>(null)

  useEffect(() => {
    if (!target) return
    const compose: ComposeTarget = async (params) => {
      if (isHandoffCompose(params) && !(await addCard(handoffDraft(params, reviewId())))) {
        throw new Error(HANDOFF_LIMIT_MESSAGE())
      }
      const addition = composerAddition(params)
      if (addition) setText((current) => appendComposerText(current, addition))
      setFocusRequest({ append: !!addition })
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
      if (!element || element.closest('[inert]')) return
      element.focus()
      if (!focusRequest.append) return
      element.setSelectionRange(element.value.length, element.value.length)
      element.scrollTop = element.scrollHeight
    })
    return () => cancelAnimationFrame(frame)
  }, [focusRequest])

  return textarea
}

export type ComposerChoice = PickerChoice

export function initialChoice(defaults: ComposerDefaults, providers: ProviderStatus[]): ComposerChoice {
  const provider = defaults.provider
  const status = providers.find((candidate) => candidate.id === provider)
  const remembered = defaults.models[provider]
  if (provider === 'antigravity')
    return {
      provider,
      model: remembered ?? status?.defaultModel ?? AGY_DEFAULT_MODEL,
      permissionMode: defaults.permissionMode,
      ...traitsForNewChoice(undefined, defaults.efforts?.[provider]),
    }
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
  const language = useLanguage()
  const key = `${language}|${content}|${width}`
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
    const label = group.querySelector<HTMLElement>('[data-chat-provider-model-picker-label]')
    const next = nextFooterFit(index, footerOverflows(group.clientWidth, widths, gap, label))
    if (next !== state.index || state.key !== key) setState({ key, index: next })
  }, [key, index, state])

  return { ref, fit: FOOTER_FITS[index] ?? FOOTER_FITS[0] }
}

export function StopButton({ onStop, showShortcut = false }: { onStop: () => Promise<void>; showShortcut?: boolean }) {
  const copy = useCopy(composerCopy)

  const [stopping, setStopping] = useState(false)
  return (
    <Button
      variant="destructive"
      size="icon-sm"
      className="rounded-full before:rounded-full"
      loading={stopping}
      title={stopping ? copy.stopping : showShortcut ? copy.stopTurnEsc : copy.stopTurn}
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
    <Alert
      variant={variant}
      className="@container/alert mx-auto mb-2 w-full max-w-(--chat-content-max-width) px-3 py-2 text-xs"
    >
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

function ProviderDisabled({ status, removed }: { status: ProviderStatus; removed: boolean }) {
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
      {removed ? copy.removedAgent(status.name) : copy.disabledCantSend(status.name)}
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
      <CircleHelp aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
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
        <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-muted p-2 font-mono text-xs leading-relaxed">
          {context.text}
        </pre>
      </CollapsiblePanel>
    </Collapsible>
  )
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
const NOTICE_LINES = 3

interface NoticeLine {
  text: string
  tone: 'info' | 'warning'
}

interface Notice {
  source: 'composer' | 'files' | 'waiting'
  lines: readonly NoticeLine[]
}

function noticeAfter(current: Notice | null, source: Notice['source'], line: NoticeLine): Notice {
  const kept = source === 'files' && current?.source === 'files' ? current.lines : []
  return { source, lines: [...kept.filter(({ text }) => text !== line.text), line].slice(-NOTICE_LINES) }
}

function useNoticeExpiry(notice: Notice | null, waitForFiles: boolean, clear: () => void) {
  useLayoutEffect(() => {
    if (!notice) return
    if (notice.source === 'waiting' && !waitForFiles) {
      clear()
      return
    }
    const timer = setTimeout(clear, NOTICE_MS)
    return () => clearTimeout(timer)
  }, [notice, waitForFiles, clear])
}

function ComposerNotice({ lines, mini }: { lines: readonly NoticeLine[]; mini: boolean }) {
  return (
    <div
      role="status"
      data-composer-notice
      className={cn(
        'mx-auto flex w-full max-w-(--chat-content-max-width) flex-col gap-1 text-foreground/80 text-xs',
        mini ? 'px-3.5 py-2' : 'mb-1.5',
      )}
    >
      {lines.map(({ text, tone }) => (
        <p key={text} className="flex items-start gap-1.5">
          {tone === 'warning' ? (
            <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0 text-warning-foreground" />
          ) : (
            <Info aria-hidden className="mt-px size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="min-w-0 wrap-anywhere">{text}</span>
        </p>
      ))}
    </div>
  )
}

export function Composer({
  predictionTurn,
  visible,
  reviews,
  thread,
  choice,
  modelProblem,
  providers,
  running,
  approvalId,
  approvalKind = null,
  history,
  activeTurn,
  sendGrant,
  onChoice,
  onSend,
  onDecline,
  stopKey,
  onStop,
  onRefreshProviders,
  refreshing,
  composeTarget,
  viewContext = null,
  mini = false,
  projectId = null,
  fileTarget,
  dropActive = false,
  takeText,
}: {
  predictionTurn: PredictionTurn | null
  visible: boolean
  reviews: Reviews
  thread: ThreadSummary | null
  choice: ComposerChoice | null
  modelProblem?: string | null
  providers: ProviderStatus[] | null
  running: boolean
  approvalId: string | null
  approvalKind?: ApprovalKind | null
  sendGrant: SendGrant | null
  history: ThreadState
  activeTurn: string | null
  onChoice: (choice: Partial<ComposerChoice>) => void
  onSend: (outgoing: Outgoing) => Promise<boolean>
  onDecline: (text: string) => Promise<boolean>
  stopKey: string
  onStop: () => Promise<void>
  onRefreshProviders: () => void
  refreshing: boolean
  composeTarget?: RefObject<ComposeTarget | null>
  viewContext?: ShownContext | null
  mini?: boolean
  projectId?: string | null
  fileTarget?: RefObject<FileTarget | null>
  dropActive?: boolean
  takeText?: RefObject<(() => string) | null>
}) {
  const copy = useCopy(composerCopy)
  const fileCopy = useCopy(fileReceiverCopy)

  const {
    input: { text, setText },
    cards,
    addCard,
  } = reviews
  const cardsRef = useRef(cards)
  cardsRef.current = cards
  const [draft, setDraft] = useState<ApprovalDraft>(() => initialApprovalDraft(approvalId, !!text.trim()))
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
  }, [takeText, setText])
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
    },
    [textareaRef, setText],
  )
  const { ref: formRef, compact } = useFooterWidth()
  const [notice, setNotice] = useState<Notice | null>(null)
  const clearNotice = useCallback(() => setNotice(null), [])
  const showNotice = useCallback(
    (text: string, source: Notice['source'] = 'composer', tone: NoticeLine['tone'] = 'info') =>
      setNotice((current) => noticeAfter(current, source, { text, tone })),
    [],
  )
  const showFileNotice = useCallback(
    (text: string, tone: NoticeLine['tone']) => {
      if (!formRef.current?.checkVisibility({ visibilityProperty: true })) return false
      showNotice(text, 'files', tone)
      return true
    },
    [formRef, showNotice],
  )
  const files = useFileReceiver({
    visible,
    onNotice: showFileNotice,
    reviews,
    projectId,
    thread,
    generation: reviews.scope.generation,
    sendGrant,
    cardsRef,
    addCard,
    insertText: insertPaths,
  })
  const transfers = useTransfers(thread?.id ?? null)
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
  const status = providers?.find((provider) => provider.id === choice?.provider)
  const preferences = useProviderPreferences()
  const added = Object.values(preferences).some((pref) => pref.added)
  const noneEnabled = !Object.values(preferences).some((pref) => pref.enabled)
  const disabled = status?.enabled === false || Boolean(choice && !preferences[choice.provider].enabled)
  const manage = () => navigate(settingsPath(PROVIDERS_SECTION))
  const ready = Boolean(!disabled && !modelProblem && canSendToProvider(status) && choice?.model)
  const hasText = text.trim().length > 0
  const plan = useMemo(() => planNotes(reviews.notes, cards), [reviews.notes, cards])
  const pendingCards = reviews.notes.length ? [...cards, plan.card] : cards
  const { paused: approvalsPaused } = useContext(ChatAccessContext)
  const paused = sendGrant === null
  const eligible = draftForGrant(draft, sendGrant)
  const held = heldOutcome(eligible, approvalId, history, activeTurn)
  const live = approvalChanged(eligible, approvalId, hasText, held)
  const mode = composerMode(live, running, approvalKind)
  const question = approvalKind === 'question' && mode === 'decline'
  const waitingFiles = files.uploads.length > 0
  const sendable =
    !paused &&
    !(approvalsPaused && mode === 'decline') &&
    reviews.ready &&
    (mode === 'decline' || !plan.error) &&
    canSubmit(mode, { ready, sending, hasText, hasCard: pendingCards.length > 0 || waitingFiles })
  const submittable = sendable && !waitingFiles
  const waitForFiles = sendable && waitingFiles
  useNoticeExpiry(notice, waitForFiles, clearNotice)
  const size = compact ? 'xs' : 'sm'

  const sendingRef = useRef(false)
  const deliver = async (outgoing: Outgoing) => {
    if (paused || !ready || sendingRef.current || waitingFiles || plan.error || !reviews.ready) return false
    sendingRef.current = true
    setSending(true)
    return reviews
      .deliver(() => onSend(outgoing))
      .finally(() => {
        sendingRef.current = false
        setSending(false)
      })
  }

  const decline = async () => {
    if (approvalsPaused) return
    setSending(true)
    const declined = await onDecline(text.trim()).finally(() => setSending(false))
    if (declined) reviews.input.delivered()
  }

  const latest = useRef({ text, cards: pendingCards, deliver })
  latest.current = { text, cards: pendingCards, deliver }

  useEffect(() => {
    if (draft === live || (approvalsPaused && held)) return
    if (held === 'send') {
      const { text: heldText, cards: heldCards, deliver: send } = latest.current
      const outgoing = outgoingMessage(heldCards, heldText)
      if (outgoing) {
        void send(outgoing).then((sent) => {
          if (sent) showNotice(localized(HELD_NOTICES.send))
        })
      }
    } else if (held === 'declined' || held === 'ended') {
      showNotice(localized(HELD_NOTICES[held]))
    }
    setDraft(live)
  }, [draft, live, approvalsPaused, held, showNotice])

  const removeCard = (card: HandoffDraft) => {
    void reviews.removeCard(card.key)
    if (card.draft) setText(removeDraftLine(text, card.draft))
  }

  const submit = async () => {
    if (waitForFiles) {
      showNotice(fileCopy.waitUpload, 'waiting', 'warning')
      return
    }
    if (!submittable) return
    if (mode === 'decline') {
      await decline()
      return
    }
    const outgoing = outgoingMessage(pendingCards, text)
    if (outgoing) await deliver(outgoing)
  }

  const stop = () => {
    setDraft((current) => ({ ...current, held: null }))
    return onStop()
  }

  const value = useMemo<ComposerValue>(() => (text ? [{ type: 'text', text }] : []), [text])
  const approvalMode = mode === 'decline' || mode === 'choose' || mode === 'held'
  const cite = useContext(CiteContext)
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
  const compactInput =
    paused ||
    question ||
    approvalMode ||
    pendingCards.length > 0 ||
    !!viewContext ||
    files.uploads.length > 0 ||
    !!reviews.error
  const prediction = usePrediction(
    predictionTurn,
    ready && reviews.ready && !sending && !text && !compactInput && !draft.held && !dropActive && !transfers.length,
  )
  const suggestion = mode === 'send' ? prediction.text : null
  const acceptPrediction = () => {
    const input = textareaRef.current
    if (!suggestion || !input || input.disabled || input.readOnly || input.value || sendingRef.current) return false
    prediction.dismiss()
    caret.current = suggestion.length
    setText(suggestion)
    return true
  }
  const sendTitle = mode === 'steer' ? copy.steerEnter : copy.sendEnter
  const hasSubmit = question || mode === 'decline' || mode === 'send' || mode === 'steer'
  const submitShown = hasSubmit && !(running && (paused || (!hasText && pendingCards.length === 0)))
  const stopShown = running && !submitShown
  const inputKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    if (suggestion && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.repeat) {
      if ((event.key === 'Tab' || event.key === 'ArrowRight') && acceptPrediction()) {
        event.preventDefault()
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        prediction.dismiss()
        return
      }
    }
    if (event.key !== 'Escape' || !running) return
    event.preventDefault()
    if (!event.repeat) void stop()
  }

  return (
    <div
      className={cn('min-h-0 shrink-0', !mini && [CHAT_COLUMN, 'pb-3 sm:pb-2.5'])}
      data-composer-mini={mini || undefined}
    >
      {thread && status && disabled ? (
        <ProviderDisabled status={status} removed={!preferences[status.id].added} />
      ) : !thread && disabled ? (
        <ComposerAlert
          icon={<CircleSlash />}
          action={
            <Button size="xs" variant="outline" onClick={manage}>
              {copy.goSettings}
            </Button>
          }
        >
          {noneEnabled ? (added ? copy.allDisabled : copy.noAgents) : copy.pickAgent}
        </ComposerAlert>
      ) : status?.preparing ? (
        <ProviderPreparing status={status} />
      ) : status && !ready && status.problem ? (
        <ProviderProblem status={status} refreshing={refreshing} onRefresh={onRefreshProviders} />
      ) : modelProblem ? (
        <ComposerAlert icon={<TriangleAlert />}>{modelProblem}</ComposerAlert>
      ) : null}
      {notice ? <ComposerNotice lines={notice.lines} mini={mini} /> : null}
      <ComposerFrame
        ref={formRef}
        value={value}
        onValueChange={(next) => setText(getComposerText(next))}
        onSubmit={() => void submit()}
        submitOnEnter="desktop"
        submitDisabled={!sendable}
        allowEmpty={(pendingCards.length > 0 || waitingFiles) && mode !== 'decline'}
        data-composer-mode={mode}
        layout={mini && !compactInput ? 'adaptive' : 'stacked'}
        className={cn(
          '@container/composer mx-auto w-full border-border/70 bg-card [--composer-radius:1rem] dark:bg-card',
          mini
            ? 'max-w-none shadow-lg/8 [--composer-min-rows:1] md:[--composer-min-rows:1] md:[--composer-max-rows:6]'
            : 'max-w-(--chat-content-max-width) shadow-sm [--composer-padding:0.5rem] @min-[28rem]/conversation:[--composer-padding:0.625rem] [--composer-max-height:24dvh]',
          compactInput && '[--composer-min-rows:1]',
          mini && dropActive && 'ring-2 ring-primary/40',
        )}
      >
        <div
          className={cn('max-h-[30dvh] min-h-0 overflow-y-auto overscroll-contain', mini && !compactInput && 'hidden')}
        >
          {paused ? (
            <ModeBanner tone="muted">
              <p className="text-muted-foreground">{copy.remotePaused}</p>
            </ModeBanner>
          ) : question ? (
            <QuestionBanner />
          ) : approvalMode ? (
            <ApprovalBanner
              mode={mode}
              busy={sending || approvalsPaused}
              onDecline={() => void decline()}
              onHold={() => setDraft({ ...live, held: sendGrant })}
              onRelease={() => setDraft((current) => ({ ...current, held: null }))}
            />
          ) : null}
          <ReviewList reviews={reviews} plan={plan} />
          {cards.length || files.uploads.length ? (
            <ComposerCards
              cards={cards}
              uploads={files.uploads}
              onRemove={removeCard}
              onCancelUpload={files.cancel}
              onResumeUpload={files.resume}
              onRetryUpload={files.retry}
              center={files.center}
            />
          ) : null}
          {transfers.length ? <TransferList transfers={transfers} /> : null}
          {viewContext ? <ViewContextLine context={viewContext} /> : null}
        </div>
        <div
          className={
            suggestion
              ? 'grid min-w-0 grid-cols-1 in-data-[layout=adaptive]:col-start-2 in-data-[layout=adaptive]:row-start-1 [&>[data-slot=composer-scroll-area]]:col-start-1 [&>[data-slot=composer-scroll-area]]:row-start-1'
              : 'contents'
          }
        >
          <ComposerInput
            aria-label={thread ? copy.inputLabelOf(thread.title) : copy.inputLabel}
            aria-description={suggestion ? copy.prediction(suggestion) : undefined}
            placeholder={
              suggestion ? '' : paused ? copy.phContinue : placeholderFor(mode, cards, thread !== null, question)
            }
            onKeyDown={inputKey}
            onCompositionStart={prediction.dismiss}
            onBeforeInput={prediction.dismiss}
            onPaste={(event) => {
              prediction.dismiss()
              pasteFiles(event)
            }}
            className="px-3.5 leading-[1.5] placeholder:text-muted-foreground"
            render={<textarea ref={textareaRef} />}
          />
          {suggestion ? (
            <Button
              type="button"
              tabIndex={-1}
              data-prediction
              variant="ghost"
              aria-label={copy.prediction(suggestion)}
              title={copy.acceptPrediction}
              aria-keyshortcuts="Tab ArrowRight"
              dir="auto"
              onMouseDown={(event) => event.preventDefault()}
              onClick={acceptPrediction}
              className={cn(
                'col-start-1 row-start-1 block h-auto max-h-[24dvh] max-w-full min-w-0 select-none justify-self-start self-start overflow-y-auto overscroll-contain whitespace-normal rounded-md border-0 px-1 py-1 text-start font-normal text-foreground/70 leading-[1.5] hover:bg-muted/60 hover:text-foreground sm:h-auto motion-safe:animate-in motion-safe:fade-in motion-safe:duration-100 pointer-coarse:after:inset-0',
                !mini && 'mx-2.5 mt-[calc(var(--composer-padding)-1px)] max-w-[calc(100%-1.25rem)]',
              )}
            >
              <span className="wrap-anywhere">
                {suggestion}&nbsp;
                <Kbd className="inline border border-foreground/15 bg-muted py-px align-middle text-foreground/75 leading-none">
                  Tab
                </Kbd>
                <span className="rounded-md bg-foreground/8 px-1.5 py-0.5 align-middle font-medium text-foreground/85 text-xs pointer-fine:hidden">
                  {copy.acceptPrediction}
                </span>
              </span>
            </Button>
          ) : null}
        </div>
        <ComposerActions>
          <ComposerActionGroup
            align="end"
            className={cn('min-w-0 flex-1 flex-nowrap gap-1', mini && suggestion && 'self-end')}
          >
            {cite ? (
              <>
                <Menu>
                  <MenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        title={copy.add}
                        aria-label={copy.add}
                        data-add-menu
                      />
                    }
                  >
                    <Plus />
                  </MenuTrigger>
                  <MenuPopup side="top" align="start">
                    <MenuItem onClick={() => picker.current?.click()} data-add-file>
                      <Paperclip />
                      {fileCopy.addFile}
                    </MenuItem>
                    <MenuItem onClick={cite}>
                      <AtSign />
                      {copy.cite}
                    </MenuItem>
                  </MenuPopup>
                </Menu>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  title={copy.cite}
                  aria-label={copy.cite}
                  onClick={cite}
                  data-cite
                >
                  <AtSign />
                </Button>
              </>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                title={fileCopy.addFile}
                aria-label={fileCopy.addFile}
                onClick={() => picker.current?.click()}
                data-add-file
              >
                <Plus />
              </Button>
            )}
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
              {choice && (thread ? disabled : noneEnabled) ? (
                <Button
                  size="xs"
                  variant="outline"
                  data-manage-agents
                  onClick={thread ? () => navigate(settingsPath(providerSectionId(thread.provider))) : manage}
                >
                  {(thread ? preferences[thread.provider].added : added) ? copy.enableAgent : copy.addAgent}
                </Button>
              ) : choice ? (
                <>
                  <ProviderModelPicker
                    choice={choice}
                    providers={providers}
                    lockedProvider={thread?.provider ?? null}
                    size={size}
                    labelLevel={footer.fit.model}
                    onChoice={onChoice}
                  />
                  {!disabled ? (
                    <ComposerPermissionModeControl
                      size={size}
                      iconOnly={footer.fit.permission === 'icon'}
                      permissionMode={choice.permissionMode}
                      provider={choice.provider}
                      onPermissionModeChange={(permissionMode) => onChoice({ permissionMode })}
                    />
                  ) : null}
                </>
              ) : (
                <span className="flex items-center gap-1.5 px-2 text-muted-foreground text-xs">
                  <Spinner className="size-3.5" aria-hidden="true" />
                  <span className="truncate">{copy.checking}</span>
                </span>
              )}
            </div>
            <div className={cn('ms-auto flex shrink-0 items-center', compact ? 'gap-1.5' : 'gap-2')}>
              {stopShown ? <StopButton key={stopKey} onStop={stop} showShortcut /> : null}
              {!submitShown ? null : question ? (
                <ComposerSubmit
                  title={copy.skipAndSend}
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
                  <span className="@[20rem]/composer:inline hidden">{copy.skipShort}</span>
                </ComposerSubmit>
              ) : mode === 'decline' ? (
                <ComposerSubmit
                  title={copy.declineExplain}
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
                  <span className="@[20rem]/composer:inline hidden">{copy.declineShort}</span>
                </ComposerSubmit>
              ) : mode === 'send' || mode === 'steer' ? (
                <ComposerSubmit
                  title={waitForFiles ? fileCopy.waitUpload : sendTitle}
                  aria-label={mode === 'steer' ? copy.steer : copy.send}
                  aria-disabled={waitForFiles || undefined}
                  data-wait-files={waitForFiles || undefined}
                  render={
                    <Button
                      size="icon"
                      loading={sending}
                      className={cn('rounded-full before:rounded-full', waitForFiles && 'opacity-64 shadow-none')}
                    />
                  }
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
