import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { Check, CircleAlert, CircleSlash, MessageCircleQuestion, ShieldAlert } from 'lucide-react'
import { createContext, memo, type ReactNode, useContext, useMemo, useRef, useState } from 'react'
import { ProviderIcon } from '@/components/chat/provider-icons'
import { BranchName } from '@/components/chat/worktree-branch'
import { api } from '@/lib/api'
import { ChatAccessContext } from '@/lib/chat-access'
import { DELEGATE_TOOL, type DelegatedTask, delegatedTask, THREAD_WINDOW_SUFFIX } from '@/lib/child-threads'
import { failedReason } from '@/lib/needs-reason'
import { usePendingApprovals } from '@/lib/pending-approvals'
import { useProviders } from '@/lib/providers'
import { navigate } from '@/lib/router'
import { threadPath } from '@/lib/routes'
import { type ApprovalEntry, receiptKey } from '@/lib/thread-state'
import { openViewRequest } from '@/lib/view-bridge'
import {
  CONSOLE_MCP_NAME,
  type PendingApprovalView,
  PROVIDER_IDS,
  type ProviderId,
  type ProviderStatus,
  type SubtaskNote,
  type ThreadItem,
  type ThreadSummary,
} from '../../../../shared/api'
import { continuationBlock, localSubtask } from '../../../../shared/subtask'
import { subtaskCardCopy } from '../../copy/components/chat/subtask-card'
import { useCopy } from '../../lib/language'
import { ConversationProjectContext, ViewOwnerContext } from './markdown'
import { QuestionScope, type RespondHandler } from './question-card'
import { SubtaskFollowUp } from './subtask-follow-up'

export type ChildApprovalRenderer = (entry: ApprovalEntry, responding: boolean, onRespond: RespondHandler) => ReactNode

export const SubtaskContext = createContext<{
  receipts?: Record<string, number>
  parent: ThreadSummary | null
  threads: ThreadSummary[] | null
  connected: boolean
  writable: boolean
}>({ parent: null, threads: null, connected: false, writable: false })

const badges = {
  completed: ['done', 'success', Check],
  failed: ['failed', 'error', CircleAlert],
  interrupted: ['interrupted', 'outline', CircleSlash],
  cancelled: ['cancelled', 'outline', CircleSlash],
  asked: ['asked', 'outline', MessageCircleQuestion],
  question: ['question', 'info', MessageCircleQuestion],
  waiting: ['waiting', 'warning', ShieldAlert],
  pending: ['pending', 'warning', MessageCircleQuestion],
  unverified: ['loadFailed', 'warning', CircleAlert],
  delegating: ['delegating', 'info', null],
  running: ['running', 'info', null],
  gone: ['gone', 'outline', CircleSlash],
  notDelegated: ['notDelegated', 'error', CircleAlert],
  offline: ['offline', 'outline', CircleSlash],
  unknown: ['unknown', 'outline', CircleAlert],
} as const

type Status = keyof typeof badges

function childStatus(child: ThreadSummary, approvals: PendingApprovalView[]): Status {
  if (child.state === 'running') return 'running'
  if (child.state === 'waiting') {
    if (!approvals.length) return 'pending'
    return approvals.every((each) => each.request.kind === 'question') ? 'question' : 'waiting'
  }
  return child.subtask?.status === 'running' ? 'unknown' : (child.subtask?.status ?? 'unknown')
}

function SubtaskStatusBadge({ status }: { status: Status }) {
  const copy = useCopy(subtaskCardCopy)
  const [label, tone, Icon] = badges[status]
  return (
    <Badge variant={tone} size="sm" className="shrink-0 gap-1" data-subtask-badge={status}>
      {Icon ? <Icon aria-hidden="true" /> : <Spinner className="size-3" aria-hidden="true" />}
      {copy[label]}
    </Badge>
  )
}

function providerBlock(agent: ProviderStatus | undefined) {
  if (!agent?.enabled) return 'disabled'
  return agent.installed && agent.loggedIn ? null : 'unavailable'
}

function providerOf(value: string | null | undefined): ProviderId | null {
  return value && (PROVIDER_IDS as readonly string[]).includes(value) ? (value as ProviderId) : null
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
  const task = useMemo(() => delegatedTask(item), [item])
  const { parent, threads, connected, writable, receipts } = useContext(SubtaskContext)
  if (!task) return null
  const candidate = task.threadId ? threads?.find((thread) => thread.id === task.threadId) : undefined
  const child = parent && candidate && localSubtask(parent, candidate, task.taskId) ? candidate : undefined
  const receipt = child && task.taskId && receipts?.[receiptKey(child.id, task.taskId)]
  return (
    <TaskView
      key={task.threadId}
      received={!!receipt && receipt === child?.lastTurn?.seq}
      task={task}
      item={item}
      child={child}
      connected={connected}
      writable={writable}
      block={parent && child ? continuationBlock(parent, child) : null}
      renderApproval={renderApproval}
    />
  )
}

const TaskView = memo(function TaskView({
  received,
  task,
  item,
  child,
  connected,
  writable,
  block,
  renderApproval,
}: {
  received: boolean
  task: DelegatedTask
  item: Extract<ThreadItem, { type: 'tool' }>
  child?: ThreadSummary
  connected: boolean
  writable: boolean
  block: ReturnType<typeof continuationBlock>
  renderApproval: ChildApprovalRenderer
}) {
  const copy = useCopy(subtaskCardCopy)
  const access = useContext(ChatAccessContext)
  const {
    list: approvals,
    verified,
    retry,
  } = usePendingApprovals(writable && connected && block !== 'readOnly' ? child : undefined)
  const open = useOpenChild(child?.id ?? null)
  const provider = providerOf(child?.provider ?? task.provider)
  const providers = useProviders()
  const agent = providers.response?.providers.find((each) => each.id === provider)
  const modelId = child?.model ?? task.model
  const model = [agent?.name ?? provider, agent?.models.find((each) => each.id === modelId)?.name ?? modelId]
    .filter(Boolean)
    .join(' · ')
  const status = !task.threadId
    ? item.status === 'running'
      ? 'delegating'
      : 'notDelegated'
    : !connected
      ? 'offline'
      : !child
        ? 'gone'
        : childStatus(child, approvals)
  const title = child?.title ?? task.title ?? task.task ?? copy.subtask
  const branch = child ? child.worktree?.branch : task.branch
  const result = child?.state === 'idle' ? child.subtask?.result : null
  const failure =
    status === 'notDelegated'
      ? item.output.trim()
      : child?.lastTurn?.outcome === 'failed' && status === 'failed'
        ? failedReason(child)
        : null
  const reason =
    block ?? (!writable ? 'readOnly' : !providers.response || providers.error ? 'unavailable' : providerBlock(agent))
  return (
    <section
      aria-label={copy.subtaskLabel(title)}
      data-subtask-card={task.threadId ?? 'pending'}
      className="my-1.5 grid grid-cols-[minmax(0,1fr)_auto] overflow-hidden rounded-lg border bg-card text-card-foreground"
    >
      <button
        type="button"
        disabled={!child}
        onClick={open}
        title={child ? copy.openInPanel : undefined}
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
        <SubtaskStatusBadge status={retry ? 'unverified' : status} />
      </button>
      {retry && (
        <Button
          size="xs"
          variant="outline"
          className="chat-approval-actions me-2 self-center"
          onClick={retry}
          data-approval-actions
        >
          {copy.retry}
        </Button>
      )}
      {result ? (
        <p
          data-subtask-result
          className="col-span-full line-clamp-4 select-text whitespace-pre-wrap break-words border-t px-3 py-2 text-muted-foreground text-xs leading-5"
        >
          {result}
        </p>
      ) : null}
      {failure && !result?.slice(0, 120).includes(failure) ? (
        <p className="col-span-full select-text whitespace-pre-wrap break-words border-t px-3 py-2 text-destructive-foreground text-xs">
          {failure}
        </p>
      ) : null}
      {task.threadId ? (
        <SubtaskFollowUp
          received={received}
          child={child}
          task={task.task}
          open={open}
          blocked={!connected ? copy.offline : reason === 'busy' ? copy.unknown : reason && copy[reason]}
        />
      ) : null}
      {child?.state === 'waiting' && (
        <QuestionScope pending={verified ? approvals : null}>
          {approvals.length > 0 && (
            <ChatAccessContext value={verified ? access : { ...access, paused: true }}>
              <div className="col-span-full border-t px-2 pb-1">
                {approvals.map((view) => (
                  <ChildApproval key={view.approvalId} view={view} render={renderApproval} />
                ))}
              </div>
            </ChatAccessContext>
          )}
        </QuestionScope>
      )}
    </section>
  )
})

function ChildApproval({ view, render }: { view: PendingApprovalView; render: ChildApprovalRenderer }) {
  const copy = useCopy(subtaskCardCopy)
  const { paused } = useContext(ChatAccessContext)
  const locked = useRef(false)
  const [responding, setResponding] = useState(false)
  const respond: RespondHandler = (approvalId, decision, answers) => {
    if (paused || locked.current) return
    locked.current = true
    setResponding(true)
    api(`/api/approvals/${encodeURIComponent(approvalId)}`, {
      method: 'POST',
      body: { decision, ...(answers ? { answers } : {}) },
    }).catch((error: Error) => {
      locked.current = false
      setResponding(false)
      toastManager.add({ title: copy.noCommit, description: error.message, type: 'error' })
    })
  }
  return render(approvalEntry(view), responding, respond)
}

export function SubtaskNotes({ notes }: { notes: readonly SubtaskNote[] }) {
  const copy = useCopy(subtaskCardCopy)

  const { threads } = useContext(SubtaskContext)
  const unique = useMemo(() => new Map(notes.map((note) => [`${note.taskId}:${note.status}`, note])), [notes])
  return (
    <div className="flex w-full flex-col items-start gap-1" data-subtask-notes>
      <p className="text-muted-foreground text-xs">{copy.consoleWrote}</p>
      <ul className="flex w-full flex-col gap-1">
        {Array.from(unique, ([key, note]) => (
          <SubtaskNoteRow key={key} note={note} child={threads?.find((thread) => thread.id === note.threadId)} />
        ))}
      </ul>
    </div>
  )
}

const SubtaskNoteRow = memo(function SubtaskNoteRow({
  note,
  child,
}: {
  note: SubtaskNote
  child: ThreadSummary | undefined
}) {
  const open = useOpenChild(child ? note.threadId : null)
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
        <SubtaskStatusBadge status={note.status === 'question' ? 'asked' : note.status} />
      </button>
    </li>
  )
})
