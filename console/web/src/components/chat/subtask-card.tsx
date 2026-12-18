import { bothOf, type LocalizedText, localized } from '@dfs/contracts'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { Check, CircleAlert, CircleSlash, type LucideIcon, MessageCircleQuestion, ShieldAlert } from 'lucide-react'
import { type ReactNode, useContext, useEffect, useState } from 'react'
import { ProviderIcon } from '@/components/chat/provider-icons'
import { BranchName } from '@/components/chat/worktree-branch'
import { api } from '@/lib/api'
import { DELEGATE_TOOL, delegatedTask, THREAD_WINDOW_SUFFIX } from '@/lib/child-threads'
import { useProviders } from '@/lib/providers'
import { navigate } from '@/lib/router'
import { threadPath } from '@/lib/routes'
import type { TimelineEntry } from '@/lib/thread-state'
import { useThreads } from '@/lib/threads'
import { openViewRequest } from '@/lib/view-bridge'
import {
  type ApprovalDecision,
  CONSOLE_MCP_NAME,
  type PendingApprovalView,
  PROVIDER_IDS,
  type ProviderId,
  type QuestionAnswer,
  type SubtaskNote,
  type ThreadItem,
  type ThreadSummary,
} from '../../../../shared/api'
import { subtaskCardCopy } from '../../copy/components/chat/subtask-card'
import { useCopy } from '../../lib/language'
import { ConversationProjectContext, ViewOwnerContext } from './markdown'

type ApprovalEntry = Extract<TimelineEntry, { kind: 'approval' }>
type Respond = (approvalId: string, decision: ApprovalDecision, answers?: QuestionAnswer[]) => void
export type ChildApprovalRenderer = (entry: ApprovalEntry, responding: boolean, onRespond: Respond) => ReactNode

type Tone = 'info' | 'warning' | 'success' | 'error' | 'outline'

interface StatusView {
  label: LocalizedText
  tone: Tone
  icon: LucideIcon | null
  busy: boolean
}

const DONE: StatusView = { label: bothOf(subtaskCardCopy, 'done'), tone: 'success', icon: Check, busy: false }
const QUESTION: StatusView = {
  label: bothOf(subtaskCardCopy, 'question'),
  tone: 'info',
  icon: MessageCircleQuestion,
  busy: false,
}

const FINISHED: Record<string, StatusView> = {
  completed: DONE,
  failed: { label: bothOf(subtaskCardCopy, 'failed'), tone: 'error', icon: CircleAlert, busy: false },
  interrupted: { label: bothOf(subtaskCardCopy, 'interrupted'), tone: 'outline', icon: CircleSlash, busy: false },
  cancelled: { label: bothOf(subtaskCardCopy, 'cancelled'), tone: 'outline', icon: CircleSlash, busy: false },
  question: QUESTION,
}

const RUNNING: StatusView = { label: bothOf(subtaskCardCopy, 'running'), tone: 'info', icon: null, busy: true }
const WAITING: StatusView = {
  label: bothOf(subtaskCardCopy, 'waiting'),
  tone: 'warning',
  icon: ShieldAlert,
  busy: false,
}
const DELEGATING: StatusView = { label: bothOf(subtaskCardCopy, 'delegating'), tone: 'info', icon: null, busy: true }
const GONE: StatusView = { label: bothOf(subtaskCardCopy, 'gone'), tone: 'outline', icon: null, busy: false }
const FAILED: StatusView = {
  label: bothOf(subtaskCardCopy, 'notDelegated'),
  tone: 'error',
  icon: CircleAlert,
  busy: false,
}

function childStatus(child: ThreadSummary | undefined, asking: boolean): StatusView {
  if (!child) return GONE
  if (child.state === 'running') return RUNNING
  if (child.state === 'waiting') return asking ? QUESTION : WAITING
  if (!child.subtask) return DONE
  return FINISHED[child.subtask.status] ?? RUNNING
}

export function SubtaskStatusBadge({ status }: { status: StatusView }) {
  const Icon = status.icon
  return (
    <Badge variant={status.tone} size="sm" className="shrink-0 gap-1" data-subtask-badge={status.label}>
      {status.busy ? <Spinner className="size-3" aria-hidden="true" /> : Icon ? <Icon aria-hidden="true" /> : null}
      {localized(status.label)}
    </Badge>
  )
}

function providerOf(value: string | null | undefined): ProviderId | null {
  return value && (PROVIDER_IDS as readonly string[]).includes(value) ? (value as ProviderId) : null
}

function useModelName(provider: ProviderId | null, model: string | null) {
  const providers = useProviders().response?.providers
  const status = providers?.find((each) => each.id === provider)
  const name = status?.models.find((each) => each.id === model)?.name ?? model
  return [status?.name ?? provider, name].filter(Boolean).join(' · ')
}

function useChildApprovals(child: ThreadSummary | undefined) {
  const [pending, setPending] = useState<PendingApprovalView[]>([])
  const waiting = child?.state === 'waiting' ? child : null
  useEffect(() => {
    if (!waiting) {
      setPending([])
      return
    }
    let live = true
    api<PendingApprovalView[]>(`/api/threads/${encodeURIComponent(waiting.id)}/approvals`)
      .then((list) => {
        if (live) setPending(list)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [waiting])
  return waiting ? pending : []
}

function approvalEntry(view: PendingApprovalView): ApprovalEntry {
  return {
    key: view.approvalId,
    kind: 'approval',
    approvalId: view.approvalId,
    request: { state: 'pending', turnId: '', itemId: view.itemId, ...view.request },
    requestedAt: 0,
    resolution: null,
  }
}

function useOpenChild(threadId: string | null) {
  const owner = useContext(ViewOwnerContext)
  const projectId = useContext(ConversationProjectContext)
  return () => {
    if (!threadId) return
    const request = {
      plugin: CONSOLE_MCP_NAME,
      window: THREAD_WINDOW_SUFFIX,
      key: threadId,
      ...(projectId ? { project: projectId } : {}),
    }
    if (owner === null || openViewRequest(owner, request)) navigate(threadPath(threadId))
  }
}

export function isSubtaskItem(item: ThreadItem) {
  return item.type === 'tool' && item.name === DELEGATE_TOOL
}

export function SubtaskCard({
  item,
  renderApproval,
}: {
  item: Extract<ThreadItem, { type: 'tool' }>
  renderApproval: ChildApprovalRenderer
}) {
  const copy = useCopy(subtaskCardCopy)

  const task = delegatedTask(item)
  const { threads } = useThreads()
  const child = task?.threadId ? threads?.find((thread) => thread.id === task.threadId) : undefined
  const approvals = useChildApprovals(child)
  const [responding, setResponding] = useState<string | null>(null)
  const open = useOpenChild(task?.threadId ?? null)
  const provider = providerOf(child?.provider ?? task?.provider)
  const model = useModelName(provider, child?.model ?? task?.model ?? null)
  if (!task) return null
  const asking = approvals.length > 0 && approvals.every((each) => each.request.kind === 'question')
  const status =
    item.status === 'running' && !task.threadId
      ? DELEGATING
      : !task.threadId
        ? FAILED
        : threads === null
          ? RUNNING
          : childStatus(child, asking)
  const title = child?.title ?? task.title ?? task.task ?? copy.subtask
  const branch = child ? (child.worktree?.branch ?? null) : task.branch
  const result = child && child.state === 'idle' ? child.subtask?.result : null
  const failure = !task.threadId && item.status !== 'running' ? item.output.trim() : null
  const respond: Respond = (approvalId, decision, answers) => {
    setResponding(approvalId)
    api(`/api/approvals/${encodeURIComponent(approvalId)}`, {
      method: 'POST',
      body: { decision, ...(answers ? { answers } : {}) },
    })
      .catch((error: Error) => toastManager.add({ title: copy.noCommit, description: error.message, type: 'error' }))
      .finally(() => setResponding(null))
  }
  return (
    <section
      aria-label={copy.subtaskLabel(title)}
      data-subtask-card={task.threadId ?? 'pending'}
      className="my-1.5 overflow-hidden rounded-lg border bg-card text-card-foreground"
    >
      <button
        type="button"
        disabled={!task.threadId}
        onClick={open}
        title={task.threadId ? copy.openInPanel : undefined}
        className="flex w-full min-w-0 cursor-pointer items-center gap-2.5 px-3 py-2 text-start outline-hidden transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-default disabled:hover:bg-transparent"
      >
        {provider ? <ProviderIcon provider={provider} className="size-4 shrink-0" /> : null}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium text-sm" title={title}>
            {title}
          </span>
          {model ? <span className="truncate text-muted-foreground text-xs">{model}</span> : null}
          {branch ? <BranchName branch={branch} className="mt-0.5" /> : null}
        </span>
        <SubtaskStatusBadge status={status} />
      </button>
      {result ? (
        <p
          data-subtask-result
          className="line-clamp-4 select-text whitespace-pre-wrap break-words border-t px-3 py-2 text-muted-foreground text-xs leading-5"
        >
          {result}
        </p>
      ) : null}
      {failure ? (
        <p className="select-text whitespace-pre-wrap break-words border-t px-3 py-2 text-destructive-foreground text-xs">
          {failure}
        </p>
      ) : null}
      {approvals.length ? (
        <div className="border-t px-2 pb-1">
          {approvals.map((view) => (
            <div key={view.approvalId}>
              {renderApproval(approvalEntry(view), responding === view.approvalId, respond)}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  )
}

export function SubtaskNotes({ notes }: { notes: readonly SubtaskNote[] }) {
  const copy = useCopy(subtaskCardCopy)

  const { threads } = useThreads()
  return (
    <div className="flex w-full flex-col items-start gap-1" data-subtask-notes>
      <p className="text-muted-foreground text-xs">{copy.consoleWrote}</p>
      <ul className="flex w-full flex-col gap-1">
        {notes.map((note) => (
          <SubtaskNoteRow
            key={`${note.taskId}:${note.status}`}
            note={note}
            child={threads?.find((thread) => thread.id === note.threadId)}
          />
        ))}
      </ul>
    </div>
  )
}

function SubtaskNoteRow({ note, child }: { note: SubtaskNote; child: ThreadSummary | undefined }) {
  const open = useOpenChild(child ? note.threadId : null)
  const status = FINISHED[note.status] ?? RUNNING
  const provider = providerOf(child?.provider)
  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={open}
        disabled={!child}
        className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-start text-xs outline-hidden transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
      >
        {provider ? <ProviderIcon provider={provider} className="size-3.5 shrink-0" /> : null}
        <span className="min-w-0 flex-1 truncate">{child?.title ?? note.title}</span>
        <SubtaskStatusBadge status={status} />
      </button>
    </li>
  )
}
