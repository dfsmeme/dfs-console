import { copyOf, messageImages, messageText, PROJECT_FILE_DRAG_TYPE, parseProjectFileDrag } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { ChatConversation } from '@dfs/ui/components/ui/chat/chat-conversation'
import { ChatJumpToLatestButton } from '@dfs/ui/components/ui/chat/chat-jump-to-latest-button'
import { ChatStatusBar } from '@dfs/ui/components/ui/chat/chat-states'
import { useChatScroll } from '@dfs/ui/components/ui/chat/hooks/use-chat-scroll'
import { Input } from '@dfs/ui/components/ui/input'
import { useSidebar } from '@dfs/ui/components/ui/sidebar'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronRight, SquarePen } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChatMenuScope, type RefillCard } from '@/components/chat/chat-menu'
import {
  Composer,
  type ComposerChoice,
  type ComposeTarget,
  initialChoice,
  StopButton,
} from '@/components/chat/composer'
import { EmptyThread } from '@/components/chat/empty-thread'
import { FileDropOverlay, useDropZone } from '@/components/chat/file-drop-zone'
import { TimelineScrollContext } from '@/components/chat/long-message'
import { MiniChat } from '@/components/chat/mini-chat'
import { QuestionScope } from '@/components/chat/question-card'
import { SubtaskContext } from '@/components/chat/subtask-card'
import { ThreadTimeline, WorkingStatus } from '@/components/chat/thread-timeline'
import { useApprovalScroll } from '@/components/chat/use-approval-scroll'
import type { FileTarget } from '@/components/chat/use-file-receiver'
import { WorktreeBranch } from '@/components/chat/worktree-branch'
import { LoadingArea } from '@/components/empty-area'
import { ProjectMenu } from '@/components/shell/project-menu'
import { useShell } from '@/components/shell/shell-context'
import { ThreadStatus } from '@/components/shell/thread-list'
import { CurrentThreadMenu } from '@/components/shell/thread-menu'
import { api } from '@/lib/api'
import { ChatAccessContext } from '@/lib/chat-access'
import { CHAT_COLUMN } from '@/lib/chat-column'
import { SourceOpenedContext } from '@/lib/citation'
import { moveDraft, takeDraftText } from '@/lib/draft-content'
import { desktopPathOf, type Received } from '@/lib/file-drop'
import { LAST_ICON_SM_GHOST_AT_END } from '@/lib/ghost-edge'
import { useGlobalPlugins } from '@/lib/global-plugins'
import type { Outgoing } from '@/lib/handoff'
import { lastReplyLead, type MiniRow, miniAnchor, miniRows } from '@/lib/mini-chat'
import { nextChoice, traitsOf } from '@/lib/model-picker'
import { askNotifyAfterSend } from '@/lib/notify'
import { referFiles } from '@/lib/project-files/chat'
import { projectSendGrant, useCachedProjectList, useDraftAccess, useProjectSendGrant } from '@/lib/projects'
import {
  providerForSession,
  providerPreferences,
  refreshProviders,
  reloadProviders,
  saveDefaults,
  useProviders as useProviderStore,
} from '@/lib/providers'
import { dropRef } from '@/lib/ref-drag'
import { navigate } from '@/lib/router'
import { draftPath } from '@/lib/routes'
import { useSettings } from '@/lib/settings'
import { renameThread } from '@/lib/thread-actions'
import { useThreadSeen } from '@/lib/thread-seen'
import {
  continuableTurn,
  isPendingApproval,
  stopTarget,
  type TurnEntry,
  undoableTurn,
  useThreadEvents,
  waitingRetry,
} from '@/lib/thread-state'
import { beginStop } from '@/lib/thread-stops'
import { switcherTitle } from '@/lib/thread-switcher'
import { beginRename, shortTitle } from '@/lib/thread-title'
import { currentThreads, listedThread, patchThread, putThread } from '@/lib/threads'
import { buildTimelineRows, groupWorkRows, timelineInfo } from '@/lib/timeline-rows'
import { libraryStatus } from '@/lib/uploads/library'
import { useReviews } from '@/lib/use-reviews'
import { notifyComposeSent, registerViewHandler } from '@/lib/view-bridge'
import { useViewContext } from '@/lib/view-context'
import { delegateFromView } from '@/lib/view-delegate'
import {
  type ApprovalDecision,
  type ApprovalResponseBody,
  type CreateThreadBody,
  canSendToProvider,
  type QuestionAnswer,
  type SendMessageBody,
  type SendMessageResponse,
  THREAD_TITLE_MAX,
  type ThreadState,
  type ThreadSummary,
  type UpdateThreadSettingsBody,
} from '../../../shared/api'
import { continueText } from '../../../shared/continue-text'
import { sameStopTarget } from '../../../shared/thread-actions'
import { fileReceiverCopy } from '../copy/components/chat/file-receiver'
import { conversationPaneCopy } from '../copy/components/conversation-pane'
import { useCopy } from '../lib/language'

export type ConversationActivity = ThreadState

export const EMPTY_REQUEST_MESSAGE = (): string => copyOf(conversationPaneCopy).emptyRequest
export const PROVIDERS_LOADING_MESSAGE = (): string => copyOf(conversationPaneCopy).providersLoading
export const PICK_MODEL_MESSAGE = (): string => copyOf(conversationPaneCopy).pickModel
export const COMPOSER_NOT_READY_MESSAGE = (): string => copyOf(conversationPaneCopy).composerNotReady

export interface MiniChatHost {
  slot: HTMLElement
  onInset: (height: number) => void
}

function useComposerHost(miniActive: boolean) {
  const [host] = useState(() => {
    const element = document.createElement('div')
    element.className = 'contents'
    return element
  })
  const chatSlot = useRef<HTMLDivElement>(null)
  const [miniSlot, setMiniSlot] = useState<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    const target = miniActive && miniSlot ? miniSlot : chatSlot.current
    if (target && host.parentElement !== target) target.appendChild(host)
  })
  return { host, chatSlot, setMiniSlot }
}

function entryPresent(root: HTMLElement | null, key: string) {
  return Boolean(root?.querySelector(`[data-entry-key="${CSS.escape(key)}"]`))
}

function useProviders(localProject: boolean, current: ThreadSummary | null) {
  const { response, refreshing } = useProviderStore()
  const providers = useMemo(
    () =>
      response && {
        ...response,
        providers: response.providers.map((provider) => providerForSession(provider, localProject, current)),
      },
    [response, localProject, current],
  )
  return {
    providers,
    refreshing,
    refresh: () => void refreshProviders(),
    reload: () => void reloadProviders(),
  }
}

const EMPTY_TURNS: ReadonlySet<string> = new Set()

function useExpandedTurns(threadId: string | null) {
  const [state, setState] = useState<{ threadId: string | null; turns: ReadonlySet<string> }>({
    threadId,
    turns: EMPTY_TURNS,
  })
  const turns = state.threadId === threadId ? state.turns : EMPTY_TURNS
  const toggle = useCallback(
    (turnId: string) => {
      setState((current) => {
        const next = new Set(current.threadId === threadId ? current.turns : EMPTY_TURNS)
        if (!next.delete(turnId)) next.add(turnId)
        return { threadId, turns: next }
      })
    },
    [threadId],
  )
  return { turns, toggle }
}

function ThreadTitle({
  title,
  draft,
  onRename,
  button,
}: {
  button: React.RefObject<HTMLButtonElement | null>
  title: string
  draft: boolean
  onRename: (title: string) => void
}) {
  const copy = useCopy(conversationPaneCopy)

  const [editing, setEditing] = useState<string | null>(null)
  const settled = useRef(false)
  const inputRef = useCallback((element: HTMLInputElement | null) => {
    if (element) beginRename(element)
  }, [])
  const finish = (save: boolean) => {
    if (settled.current || editing === null) return
    settled.current = true
    const next = editing.trim()
    setEditing(null)
    if (save && next && next !== title) onRename(next)
  }
  if (editing !== null) {
    return (
      <Input
        size="sm"
        ref={inputRef}
        value={editing}
        maxLength={THREAD_TITLE_MAX}
        aria-label={copy.threadTitle}
        onChange={(event) => setEditing(event.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') finish(true)
          if (event.key === 'Escape') finish(false)
        }}
        className="-ms-2 min-w-0 flex-1 font-medium"
      />
    )
  }
  if (draft) return <h2 className="min-w-0 truncate font-medium text-muted-foreground text-sm">{title}</h2>
  return (
    <h2 className="flex min-w-0">
      <button
        ref={button}
        type="button"
        title={title}
        onClick={() => {
          settled.current = false
          setEditing(title)
        }}
        className="-mx-1.5 min-w-0 cursor-text truncate rounded-md px-1.5 py-0.5 text-start font-semibold text-foreground text-sm outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
      >
        {shortTitle(title)}
      </button>
    </h2>
  )
}

export function ConversationPane({
  projectId,
  projectLabel,
  projectHint,
  threadId,
  owner,
  visible,
  threads,
  threadsError,
  onSettled,
  onActivity,
  headerEnd,
  newThread = true,
  mini = null,
}: {
  projectId: string
  projectLabel: string | null
  projectHint?: string
  threadId: string | null
  owner: string
  visible: boolean
  threads: ThreadSummary[] | null
  threadsError: string | null
  onSettled: (thread: ThreadSummary) => void
  onActivity?: (activity: ConversationActivity) => void
  headerEnd?: ReactNode
  newThread?: boolean
  mini?: MiniChatHost | null
}) {
  const copy = useCopy(conversationPaneCopy)

  const upsert = putThread
  const patch = patchThread
  const [draftChoice, setDraftChoice] = useState<ComposerChoice | null>(null)
  const [error, setError] = useState<string | { approvalId: string; message: string } | null>(null)
  const [responding, setResponding] = useState<ReadonlySet<string>>(new Set())
  const { state: sidebarState } = useSidebar()
  const titleButton = useRef<HTMLButtonElement>(null)
  const { wide, showChat, chatShown, setPanelMode } = useShell()
  const miniActive = mini !== null
  const composerHost = useComposerHost(miniActive)
  const [miniOpen, setMiniOpen] = useState(false)
  const hideMiniHistory = useCallback(() => setMiniOpen(false), [])
  const reveal = useRef<string | null>(null)
  const composeTarget = useRef<ComposeTarget | null>(null)
  const takeText = useRef<(() => string) | null>(null)
  const fileTarget = useRef<FileTarget | null>(null)
  const dropFiles = useCallback((received: Received) => fileTarget.current?.(received), [])
  const dropRefHere = useCallback(
    (transfer: DataTransfer) => {
      const lost = copyOf(fileReceiverCopy).refLost
      if (dropRef(transfer, owner) !== 'lost') setError((current) => (current === lost ? null : current))
      else if (miniActive) toastManager.add({ title: lost, type: 'error' })
      else setError(lost)
    },
    [owner, miniActive],
  )
  const dropProjectFiles = useCallback(
    (transfer: DataTransfer) => {
      const dragged = parseProjectFileDrag(transfer.getData(PROJECT_FILE_DRAG_TYPE))
      if (!dragged) return
      const fail = (message: string) => {
        if (miniActive) toastManager.add({ title: message, type: 'error' })
        else setError(message)
      }
      const wrong = copyOf(fileReceiverCopy).wrongProject
      if (dragged.projectId !== projectId) return fail(wrong)
      setError((current) => (current === wrong ? null : current))
      referFiles(owner, projectId, dragged.paths).catch((problem: Error) => fail(problem.message))
    },
    [owner, projectId, miniActive],
  )
  const plugins = useGlobalPlugins()
  const library = plugins === null || libraryStatus(plugins) !== null
  const drop = useDropZone({ onFiles: dropFiles, onRef: dropRefHere, onProjectFiles: dropProjectFiles })
  const root = useRef<HTMLDivElement>(null)
  const current = threads?.find((thread) => thread.id === threadId) ?? null
  const remote = useCachedProjectList()?.projects.find((project) => project.id === projectId)?.remote
  const readOnly =
    current?.historyThrough !== undefined ||
    remote?.status === 'revoked' ||
    remote?.status === 'expired' ||
    Boolean(threadId && remote?.closedThreads?.includes(threadId))
  const grant = useProjectSendGrant(projectId, threadId)
  const { providers, refreshing, refresh, reload: reloadProviders } = useProviders(grant === 'local', current)
  const codex = providers?.providers.find((provider) => provider.id === 'codex')
  const localOnly = current?.codexLocalOnly === true && !codex?.codexLocal
  const historyOnly = readOnly || localOnly
  const sendGrant = historyOnly || (grant !== 'local' && threadId && !current) ? null : grant
  const reviews = useReviews(owner, projectId, threadId, sendGrant)
  const viewContext = useViewContext(owner, reviews)
  const canSend = () => {
    if (sendGrant === 'local') return true
    if (!sendGrant || sendGrant !== projectSendGrant(projectId, threadId)) return false
    if (!threadId) return true
    const latest = currentThreads()?.find((thread) => thread.id === threadId)
    return latest?.projectId === projectId && latest.historyThrough === undefined
  }
  useThreadSeen(current, visible && chatShown && !miniActive && !readOnly)
  useEffect(() => {
    if (threadId || !visible) return
    const moved = takeDraftText(projectId)
    if (moved) composeTarget.current?.({ text: moved })
  }, [threadId, visible, projectId])

  useEffect(() => {
    if (!providers) return
    if (!draftChoice) setDraftChoice(initialChoice(providers.defaults, providers.providers))
    else if (
      !threadId &&
      draftChoice.provider === 'codex' &&
      !draftChoice.model &&
      codex?.codexLocal &&
      codex.defaultModel
    )
      setDraftChoice(nextChoice(draftChoice, { model: codex.defaultModel }, providers))
  }, [providers, draftChoice, threadId, codex])

  const through = readOnly ? (current?.historyThrough ?? 0) : undefined
  const { thread, loaded, connection, latestThread } = useThreadEvents(threadId, visible && through !== 0, through)
  const active = current !== null && current.state !== 'idle'
  const idleHistory = localOnly || (readOnly && !active)
  const connected = connection === 'ready'
  const paused = !sendGrant || !connected
  const chatAccess = useMemo(() => ({ paused, idleHistory }), [paused, idleHistory])
  const view = useMemo(() => {
    if (!historyOnly) return thread
    return {
      ...thread,
      runningTurn: active ? thread.runningTurn : null,
      entries: thread.entries.map((entry) =>
        entry.kind === 'approval' && !entry.resolution
          ? { ...entry, resolution: { decision: 'expired' as const, feedback: null } }
          : entry,
      ),
    }
  }, [thread, historyOnly, active])
  const info = useMemo(() => timelineInfo(view), [view])
  const expanded = useExpandedTurns(threadId)
  const rows = useMemo(
    () => groupWorkRows(buildTimelineRows(view, expanded.turns, info), view.runningTurn),
    [view, expanded.turns, info],
  )
  const { pending } = info
  const firstPending = pending[0]
  const target = current && through !== 0 ? stopTarget(view, current) : undefined
  const running = Boolean(target) || (current ? active && !current.stopTarget : Boolean(view.runningTurn))
  const followed = useChatScroll({ active: chatShown && visible, itemCount: rows.length, layoutKey: view.lastSeq })
  const scroll = useApprovalScroll(followed, firstPending?.approvalId ?? null)
  const scrollRef = useRef(scroll)
  scrollRef.current = scroll
  const { atBottomRef, resetScroll } = followed
  const stickNow = useCallback(() => {
    atBottomRef.current = true
  }, [atBottomRef])
  const choice: ComposerChoice | null = current
    ? {
        provider: current.provider,
        model: current.model,
        permissionMode: current.permissionMode,
        effort: current.effort,
        fast: current.fast,
        ultracode: current.ultracode,
      }
    : draftChoice

  const { snapshot } = useSettings()
  const source = choice?.provider === 'codex' && codex?.codexLocal?.selected ? { codexLocal: true } : {}
  const unavailableModel =
    choice?.provider === 'codex' &&
    !!codex?.codexLocal &&
    !running &&
    canSendToProvider(codex) &&
    codex.models.length > 0 &&
    !codex.models.some((option) => option.id === choice.model) &&
    !providerPreferences(snapshot, 'codex').custom.some((option) => option.id === choice.model)
  const modelProblem = unavailableModel ? copy.pickAvailableModel : null

  const latestProviders = useRef(providers)
  latestProviders.current = providers
  const previousThread = useRef(threadId)
  useEffect(() => {
    if (previousThread.current === threadId) return
    previousThread.current = threadId
    setError(null)
    resetScroll()
    const known = latestProviders.current
    if (threadId === null && known) setDraftChoice(initialChoice(known.defaults, known.providers))
  }, [threadId, resetScroll])

  const access = useDraftAccess(projectId)
  const startDraft = () => {
    if (access.current()) navigate(draftPath(projectId))
  }

  const changeChoice = (partial: Partial<ComposerChoice>) => {
    setError(null)
    const base = current ? choice : draftChoice
    if (!base) return
    const next = nextChoice(base, partial, providers)
    if (current) {
      const { provider: _provider, ...changed } = partial
      api<ThreadSummary>(`/api/threads/${encodeURIComponent(current.id)}/settings`, {
        method: 'POST',
        body: {
          ...(partial.model === undefined ? changed : { ...changed, ...traitsOf(next) }),
          remember: true,
        } satisfies UpdateThreadSettingsBody,
      })
        .then((thread) => {
          upsert(thread)
          reloadProviders()
        })
        .catch((e: Error) => setError(e.message))
      patch(current.id, { model: next.model, permissionMode: next.permissionMode, ...traitsOf(next) })
      return
    }
    setDraftChoice(next)
    saveDefaults({
      provider: next.provider,
      model: next.model,
      permissionMode: next.permissionMode,
      effort: next.effort,
    }).catch((e: Error) => setError(e.message))
  }

  const recovering = useRef(false)
  const send = async ({ message, handoffs }: Outgoing, intent: 'continue' | 'message' = 'message') => {
    if (!canSend() || modelProblem) return false
    const turnId = current?.recoveryTurnId
    if (turnId && recovering.current) return false
    if (turnId) recovering.current = true
    setError(null)
    stickNow()
    const taken = turnId && intent === 'continue' ? null : viewContext.take()
    const withContext = taken ? { ...message, context: taken.text, contextSummary: taken.summary } : message
    try {
      if (current) {
        const body: SendMessageBody = {
          ...withContext,
          ...source,
          steer: true,
          ...(turnId ? { recovery: { turnId, intent } } : {}),
        }
        const sent = await api<SendMessageResponse>(`/api/threads/${encodeURIComponent(current.id)}/messages`, {
          method: 'POST',
          body,
        })
        if ('needsInput' in sent) {
          setError(sent.needsInput)
          if (intent === 'continue') reviews.input.setText((text) => text || message.text)
          return false
        }
        upsert(sent.thread)
        askNotifyAfterSend()
        for (const handoff of handoffs) notifyComposeSent(owner, handoff, sent.thread.id)
        if (taken) await viewContext.sent(taken, sent.thread.id)
        return true
      }
      if (!draftChoice) return false
      const body: CreateThreadBody = { ...draftChoice, ...withContext, ...source, remember: true }
      const thread = await api<ThreadSummary>(`/api/projects/${encodeURIComponent(projectId)}/threads`, {
        method: 'POST',
        body,
      })
      askNotifyAfterSend()
      reloadProviders()
      await reviews.settle(thread.id)
      onSettled(thread)
      for (const handoff of handoffs) notifyComposeSent(owner, handoff, thread.id)
      if (taken) await viewContext.sent(taken, thread.id)
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    } finally {
      if (turnId) recovering.current = false
    }
  }

  const rename = (title: string) => {
    if (!current) return
    setError(null)
    void renameThread(current.id, title).then((result) => {
      if (!result.ok) setError(result.error)
    })
  }

  const waiting = target?.waiting && waitingRetry(view)
  const stopKey = JSON.stringify([projectId, threadId, target?.turnId, target?.seq, through])
  const stop = async (retry?: TurnEntry) => {
    if (!visible || !current || !target || localOnly) return
    if (retry && (!target.waiting || retry.turnId !== target.turnId || retry.seq !== target.seq)) return
    const latest = listedThread(current.id)
    if (!latest || latest.projectId !== projectId || latest.historyThrough !== current.historyThrough) return
    if (readOnly && latest.state === 'idle') return
    const body = latestThread()
    if (!body || !sameStopTarget(stopTarget(body, latest), target)) return
    const finish = beginStop(latest, target)
    if (!finish) return
    setError(null)
    try {
      await api(`/api/threads/${encodeURIComponent(current.id)}/stop`, { method: 'POST', body: target })
      finish(true)
    } catch (error) {
      if (finish(false)) setError((error as Error).message)
    }
  }

  const respond = async (
    approvalId: string,
    decision: ApprovalDecision,
    feedback = '',
    answers: QuestionAnswer[] | undefined = undefined,
  ) => {
    if (!connected || !canSend() || !isPendingApproval(latestThread(), approvalId)) return false
    setError(null)
    setResponding((set) => new Set(set).add(approvalId))
    const body: ApprovalResponseBody = {
      decision,
      feedback: feedback.trim() || undefined,
      ...(answers ? { answers } : {}),
    }
    try {
      await api(`/api/approvals/${encodeURIComponent(approvalId)}`, { method: 'POST', body })
      return true
    } catch (e) {
      if (isPendingApproval(latestThread(), approvalId)) setError({ approvalId, message: (e as Error).message })
      return false
    } finally {
      setResponding((set) => {
        const next = new Set(set)
        next.delete(approvalId)
        return next
      })
    }
  }

  const decline = async (text: string) => (firstPending ? respond(firstPending.approvalId, 'decline', text) : false)

  const activity: ConversationActivity = pending.length ? 'waiting' : running ? 'running' : 'idle'
  useEffect(() => onActivity?.(activity), [activity, onActivity])

  const handlers = {
    visible,
    source,
    modelProblem,
    threadId,
    canSend,
    draftChoice,
    providers,
    stickNow,
    reloadProviders,
    showChat,
    reviews,
    viewContext,
    onSettled,
    miniActive,
  }
  const latest = useRef(handlers)
  latest.current = handlers

  useEffect(
    () =>
      registerViewHandler(owner, 'message', async (message) => {
        const { threadId: openThread, draftChoice: choice, providers: known } = latest.current
        if (!latest.current.canSend()) throw new Error(COMPOSER_NOT_READY_MESSAGE())
        if (latest.current.modelProblem) throw new Error(latest.current.modelProblem)
        const text = messageText(message.content)
        if (!text) throw new Error(EMPTY_REQUEST_MESSAGE())
        const images = messageImages(message.content)
        setError(null)
        latest.current.stickNow()
        const taken = latest.current.viewContext.take()
        const context = taken ? { context: taken.text, contextSummary: taken.summary } : {}
        if (openThread) {
          const body: SendMessageBody = {
            text,
            pick: message.pick,
            images,
            steer: true,
            ...context,
            ...latest.current.source,
          }
          const sent = await api<SendMessageResponse>(`/api/threads/${encodeURIComponent(openThread)}/messages`, {
            method: 'POST',
            body,
          })
          if ('needsInput' in sent) throw new Error(sent.needsInput)
          putThread(sent.thread)
          askNotifyAfterSend()
          if (taken) await latest.current.viewContext.sent(taken, sent.thread.id)
          return { threadId: sent.thread.id, delivery: sent.delivery }
        }
        if (!choice || !known) throw new Error(PROVIDERS_LOADING_MESSAGE())
        const status = known.providers.find((provider) => provider.id === choice.provider)
        if (!canSendToProvider(status)) {
          throw new Error(status?.problem ?? copyOf(conversationPaneCopy).unavailable(status?.name ?? choice.provider))
        }
        if (!choice.model) throw new Error(PICK_MODEL_MESSAGE())
        const body: CreateThreadBody = {
          ...choice,
          text,
          pick: message.pick,
          images,
          ...context,
          ...latest.current.source,
        }
        const thread = await api<ThreadSummary>(`/api/projects/${encodeURIComponent(projectId)}/threads`, {
          method: 'POST',
          body,
        })
        askNotifyAfterSend()
        latest.current.reloadProviders()
        await latest.current.reviews.settle(thread.id)
        latest.current.onSettled(thread)
        if (taken) await latest.current.viewContext.sent(taken, thread.id)
        return { threadId: thread.id, delivery: 'turn' }
      }),
    [projectId, owner],
  )

  useEffect(
    () =>
      registerViewHandler(owner, 'delegate', async (params) => {
        const parentId = latest.current.threadId
        const { result, thread } = await delegateFromView({ parentId, projectId }, params)
        if (!parentId && thread.projectId === projectId) {
          latest.current.reloadProviders()
          await latest.current.reviews.settle(thread.id)
          latest.current.onSettled(thread)
        }
        return result
      }),
    [projectId, owner],
  )

  useEffect(
    () =>
      registerViewHandler(owner, 'compose', async (params) => {
        const target = composeTarget.current
        if (!target) throw new Error(COMPOSER_NOT_READY_MESSAGE())
        if (latest.current.visible && !latest.current.miniActive) latest.current.showChat(true)
        await target(params)
        return { composed: true }
      }),
    [owner],
  )

  const lastTurn = view.turns.at(-1)
  const predictionTurn =
    connection !== 'disconnected' &&
    loaded &&
    sendGrant === 'local' &&
    current &&
    !current.archived &&
    (current.provider !== 'codex' ||
      (!codex?.codexTestLogin && !!current.codexLocal === !!codex?.codexLocal?.selected)) &&
    !current.parentId &&
    !current.subtask &&
    lastTurn &&
    !view.undone[lastTurn] &&
    (view.runningTurn === lastTurn || view.turnTimes[lastTurn]?.outcome === 'completed')
      ? {
          threadId: current.id,
          id: lastTurn,
          endedAt: view.turnTimes[lastTurn].endedAt,
          visible: visible && (chatShown || miniActive) && connected && (!running || view.runningTurn === lastTurn),
        }
      : null
  const draft = !threadId
  const worktree = current?.worktree
  const composer = historyOnly ? (
    <div className="flex items-center gap-3 border-t px-4 py-3 text-muted-foreground text-sm" data-remote-history>
      <p className="flex-1">{localOnly ? (providers ? copy.localOnly : copy.providersLoading) : copy.remoteHistory}</p>
      {target && !localOnly ? <StopButton key={stopKey} onStop={stop} /> : null}
    </div>
  ) : (
    <Composer
      predictionTurn={predictionTurn}
      visible={visible}
      reviews={reviews}
      thread={current}
      choice={choice}
      modelProblem={modelProblem}
      providers={providers?.providers ?? null}
      running={running}
      approvalId={firstPending?.approvalId ?? null}
      approvalKind={firstPending?.request.kind === 'question' ? 'question' : firstPending ? 'approval' : null}
      history={view}
      activeTurn={target?.turnId ?? (running ? view.runningTurn : null)}
      sendGrant={sendGrant}
      onChoice={changeChoice}
      onSend={send}
      onDecline={decline}
      stopKey={stopKey}
      onStop={stop}
      onRefreshProviders={refresh}
      refreshing={refreshing}
      composeTarget={composeTarget}
      viewContext={viewContext.shown}
      takeText={takeText}
      mini={miniActive}
      projectId={projectId}
      fileTarget={fileTarget}
      dropActive={drop.active !== null}
    />
  )
  const shortRows = useMemo(
    () => (miniActive ? miniRows(view, idleHistory, info) : []),
    [miniActive, view, idleHistory, info],
  )
  const lead = useMemo(() => (miniActive ? lastReplyLead(view) : null), [miniActive, view])
  const fullView = useCallback(
    (shownRows: readonly MiniRow[], index: number | null) => {
      const key =
        index === null ? null : miniAnchor(shownRows, index, (candidate) => entryPresent(root.current, candidate))
      reveal.current = key
      atBottomRef.current = key === null
      setMiniOpen(false)
      setPanelMode('split')
    },
    [atBottomRef, setPanelMode],
  )
  useLayoutEffect(() => {
    const key = reveal.current
    if (!chatShown || !visible || key === null) return
    reveal.current = null
    const element = root.current?.querySelector<HTMLElement>(`[data-entry-key="${CSS.escape(key)}"]`)
    element?.scrollIntoView({ block: 'start' })
  }, [chatShown, visible])
  useEffect(() => {
    if (!miniActive) setMiniOpen(false)
  }, [miniActive])
  const respondFromList = (approvalId: string, decision: ApprovalDecision, answers?: QuestionAnswer[]) =>
    void respond(approvalId, decision, '', answers)
  const acting = useRef({ respond: respondFromList, send, stop })
  acting.current = { respond: respondFromList, send, stop }
  const [timelineActions] = useState(() => ({
    respond: (...args: Parameters<typeof respondFromList>) => acting.current.respond(...args),
    resume: () => void acting.current.send({ message: { text: continueText() }, handoffs: [] }, 'continue'),
    stop: (retry: TurnEntry) => void acting.current.stop(retry),
  }))
  const shownError =
    typeof error === 'string'
      ? error
      : error && isPendingApproval(view, error.approvalId)
        ? error.message
        : threadsError
  const errorLine = shownError ? (
    <p
      role="alert"
      className={cn(CHAT_COLUMN, 'shrink-0 pb-2 text-destructive-foreground text-xs', miniActive && 'pt-2')}
    >
      <ErrorText text={shownError} />
    </p>
  ) : null
  const status = activity === 'idle' ? null : activity
  const composerAccess = {
    hasText: Boolean(reviews.input.text.trim()),
    fill: (text: string, cards: readonly RefillCard[] = []) => {
      const target = composeTarget.current
      if (!target) {
        setError(COMPOSER_NOT_READY_MESSAGE())
        return
      }
      void (async () => {
        for (const card of cards) await target(card)
        if (text.trim() || !cards.length) await target({ text })
      })().catch((e: Error) => setError(e.message))
    },
  }
  const contentClassName = cn(CHAT_COLUMN, 'pt-2 pb-4 @max-[28rem]/conversation:pb-3 @max-[18rem]/conversation:pt-1')

  const pane = (
    <div
      ref={root}
      className="@container/conversation relative flex min-h-0 min-w-0 flex-1 flex-col"
      {...drop.handlers}
    >
      {drop.active && !miniActive ? (
        <FileDropOverlay kind={drop.active} upload={desktopPathOf() === null} media={library ? drop.media : 'none'} />
      ) : null}
      <QuestionScope pending={pending}>
        <ChatMenuScope root={root} projectId={projectId} owner={owner} composer={composerAccess}>
          <header className="shrink-0 border-b sm:border-0">
            <div className={cn(CHAT_COLUMN, 'flex h-12 items-center gap-1 sm:h-14', LAST_ICON_SM_GHOST_AT_END)}>
              <div className="flex min-w-0 flex-1 items-center gap-2" data-chat-title>
                {newThread && projectLabel && sidebarState === 'collapsed' ? (
                  <>
                    <ProjectMenu
                      projectId={projectId}
                      label={projectLabel}
                      hint={projectHint}
                      compact
                      className="-ms-1 max-sm:hidden"
                    />
                    <ChevronRight
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-muted-foreground max-sm:hidden"
                    />
                  </>
                ) : null}
                <ThreadStatus kind={status} />
                <ThreadTitle
                  button={titleButton}
                  key={readOnly ? 'history' : (threadId ?? 'draft')}
                  title={switcherTitle(threads, threadId)}
                  draft={draft || readOnly}
                  onRename={rename}
                />
                {worktree ? <WorktreeBranch worktree={worktree} className="max-w-[50%] shrink" /> : null}
              </div>
              {scroll.showJump ? (
                <ChatJumpToLatestButton onClick={scroll.scrollToLatest}>{copy.jumpLatest}</ChatJumpToLatestButton>
              ) : null}
              {current && !readOnly ? (
                <CurrentThreadMenu
                  thread={current}
                  threads={threads}
                  onRename={() => titleButton.current?.click()}
                  onNew={newThread && access.grant && wide && sidebarState !== 'collapsed' ? startDraft : undefined}
                />
              ) : null}
              {newThread && (!wide || sidebarState === 'collapsed' || !current) ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={startDraft}
                  disabled={draft || !access.grant}
                  title={copy.newThread}
                  aria-label={copy.newThread}
                  className="text-muted-foreground"
                >
                  <SquarePen />
                </Button>
              ) : null}
              {headerEnd}
            </div>
          </header>
          {!draft && loaded && connection === 'disconnected' ? (
            <ChatStatusBar
              title={copy.disconnected}
              description={copy.reconnecting}
              action={<Spinner className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
            />
          ) : null}
          <ChatConversation
            scroll={scroll}
            label={copy.history}
            live="off"
            fade={false}
            data-chat-log
            contentClassName={cn(
              contentClassName,
              draft
                ? 'flex min-h-full flex-col justify-center px-0 [@media(max-height:740px)]:[&_[data-slot=empty]]:py-2'
                : !loaded && 'flex h-full flex-col',
            )}
          >
            {draft ? (
              <EmptyThread
                projectId={projectId}
                projectLabel={projectLabel}
                projectHint={projectHint}
                onMove={(target) => moveDraft(projectId, target, takeText.current)}
                onExample={(text) => composeTarget.current?.({ text })}
              />
            ) : !loaded ? (
              <LoadingArea title={copy.loading} data-thread-loading />
            ) : (
              <>
                <TimelineScrollContext.Provider value={scrollRef}>
                  <ThreadTimeline
                    rows={rows}
                    responding={responding}
                    undoableTurn={running || !sendGrant ? null : undoableTurn(view)}
                    continueTurn={running || !sendGrant ? null : continuableTurn(view)}
                    recoveryTurn={current?.recoveryTurnId}
                    running={running}
                    onRespond={timelineActions.respond}
                    onToggleTurn={expanded.toggle}
                    onContinue={timelineActions.resume}
                    onStopRetry={timelineActions.stop}
                  />
                </TimelineScrollContext.Provider>
                {(running || view.runningTurn) && !waiting ? (
                  <WorkingStatus
                    startedAt={(view.runningTurn && view.turnTimes[view.runningTurn]?.startedAt) || null}
                    waitingSince={info.waitingSince}
                  />
                ) : null}
              </>
            )}
          </ChatConversation>
          <div ref={composerHost.chatSlot} className="contents" data-chat-composer />
          <SourceOpenedContext.Provider value={hideMiniHistory}>
            {createPortal(
              <>
                {errorLine}
                {composer}
              </>,
              composerHost.host,
            )}
            {mini
              ? createPortal(
                  <MiniChat
                    activity={activity}
                    lead={lead}
                    rows={shortRows}
                    running={running}
                    open={miniOpen}
                    onOpenChange={setMiniOpen}
                    composerSlot={composerHost.setMiniSlot}
                    responding={responding}
                    onRespond={respondFromList}
                    onFullView={fullView}
                    onInset={mini.onInset}
                  />,
                  mini.slot,
                )
              : null}
          </SourceOpenedContext.Provider>
        </ChatMenuScope>
      </QuestionScope>
    </div>
  )
  const { receipts } = view
  const subtasks = useMemo(
    () => ({
      receipts,
      parent: current,
      threads,
      connected: connected && !threadsError,
      writable: sendGrant === 'local' && visible,
    }),
    [current, threads, connected, threadsError, sendGrant, visible, receipts],
  )
  return (
    <ChatAccessContext value={chatAccess}>
      <SubtaskContext value={subtasks}>{pane}</SubtaskContext>
    </ChatAccessContext>
  )
}
