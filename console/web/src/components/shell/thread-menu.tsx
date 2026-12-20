import { Alert, AlertDescription, AlertTitle } from '@dfs/ui/components/ui/alert'
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from '@dfs/ui/components/ui/alert-dialog'
import { Button } from '@dfs/ui/components/ui/button'
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { toastManager } from '@dfs/ui/components/ui/toast'
import {
  Archive,
  ArchiveRestore,
  Ellipsis,
  ExternalLink,
  Filter,
  Link2,
  type LucideIcon,
  MailWarning,
  PencilLine,
  Pin,
  PinOff,
  Sparkles,
  SquarePen,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
  copyWithToast,
  ItemMenu,
  ItemMenuGroups,
  type ItemMenuState,
  ItemMenuTitle,
  menuRowOf,
  useItemMenu,
} from '@/components/item-menu'
import { api } from '@/lib/api'
import { dropConversation, type KeptDraft, renewDraft } from '@/lib/deck'
import { useDraftAccess } from '@/lib/projects'
import { reviewScope } from '@/lib/review-store'
import { navigate } from '@/lib/router'
import { draftPath, threadPath } from '@/lib/routes'
import { archiveThread, deleteThread, dismissAttention, pinThread, retitleThread } from '@/lib/thread-actions'
import {
  busyChildrenByParent,
  DESTRUCTIVE_ACTIONS,
  DRAFT_LABEL,
  deleteConfirmText,
  discardDraftConfirm,
  draftMenuModel,
  leftoverRows,
  MENU_ATTR,
  menuTargetValue,
  parseMenuTarget,
  type ThreadMenuAction,
  type ThreadMenuTarget,
  threadLink,
  threadMenuModel,
} from '@/lib/thread-menu'
import { markSeen } from '@/lib/thread-seen'
import { shortTitle } from '@/lib/thread-title'
import type { ThreadDeletePreview, ThreadSummary, WorktreeLeftover } from '../../../../shared/api'
import { canMarkUnseen, isFailed } from '../../../../shared/thread-attention'
import { conversationPaneCopy } from '../../copy/components/conversation-pane'
import { threadMenuCopy } from '../../copy/components/shell/thread-menu'
import { useCopy } from '../../lib/language'
import { useShell } from './shell-context'

export type ThreadMenuState = ItemMenuState<ThreadMenuTarget>

export function menuRow(target: ThreadMenuTarget) {
  return menuRowOf(MENU_ATTR, menuTargetValue(target))
}

export function useThreadMenu() {
  return useItemMenu(MENU_ATTR, parseMenuTarget)
}

const ICONS: Record<ThreadMenuAction, LucideIcon> = {
  'open-tab': ExternalLink,
  rename: PencilLine,
  retitle: Sparkles,
  pin: Pin,
  unpin: PinOff,
  'mark-unseen': MailWarning,
  'only-project': Filter,
  'new-thread': SquarePen,
  'copy-link': Link2,
  dismiss: X,
  archive: Archive,
  unarchive: ArchiveRestore,
  delete: Trash2,
  'discard-draft': Trash2,
}

export type ThreadConfirm =
  | { kind: 'delete'; thread: ThreadSummary }
  | { kind: 'discard'; draft: KeptDraft; visible: boolean }

export interface ThreadMenuDeps {
  threads: readonly ThreadSummary[] | null
  drafts: readonly KeptDraft[]
  filter: string | null
  currentThread: string | null
  currentDraft: string | null
  onRename: (threadId: string) => void
  onConfirm: (confirm: ThreadConfirm) => void
  onFilter: (projectId: string | null) => void
}

function failed(title: string, error: string) {
  toastManager.add({ title, description: error, type: 'error' })
}

export function discardDraft(draft: KeptDraft, visible: boolean) {
  void reviewScope(draft.projectId, null)
    .discard()
    .catch(() => {})
  if (visible) {
    renewDraft(draft.key)
    navigate(draftPath(draft.projectId), { replace: true })
    return
  }
  dropConversation(draft.key)
}

export function useArchiveThread() {
  const tx = useCopy(threadMenuCopy)
  return async (threadId: string, archived: boolean) => {
    const result = await archiveThread(threadId, archived)
    if (!result.ok) failed(archived ? tx.archiveFailed : tx.unarchiveFailed, result.error)
    return result.ok
  }
}

function useChangeThread() {
  const tx = useCopy(threadMenuCopy)
  const archive = useArchiveThread()
  return (thread: ThreadSummary, action: ThreadMenuAction) => {
    switch (action) {
      case 'pin':
      case 'unpin':
        void pinThread(thread.id, action === 'pin').then((result) => {
          if (!result.ok) failed(action === 'pin' ? tx.pinFailed : tx.unpinFailed, result.error)
        })
        return
      case 'archive':
      case 'unarchive':
        void archive(thread.id, action === 'archive')
        return
    }
  }
}

export function CurrentThreadMenu({
  thread,
  threads,
  onRename,
  onNew,
}: {
  thread: ThreadSummary
  threads: ThreadSummary[] | null
  onRename: () => void
  onNew?: () => void
}) {
  const tx = useCopy(conversationPaneCopy)
  const changeThread = useChangeThread()
  const busy = useMemo(() => busyChildrenByParent(threads), [threads])
  const actions = threadMenuModel(thread, busy.get(thread.id)).flat()
  const order: ThreadMenuAction[] = ['pin', 'unpin', 'rename', 'archive', 'unarchive']
  if (onNew) order.push('new-thread')
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={tx.manage} title={tx.manage} data-current-thread-menu />
        }
      >
        <Ellipsis />
      </MenuTrigger>
      <MenuPopup align="end" className="max-w-72">
        {order.map((action) => {
          const entry = actions.find((item) => item.action === action)
          if (!entry) return null
          const Icon = ICONS[action]
          return (
            <MenuItem
              key={action}
              disabled={!!entry.disabled}
              onClick={() => {
                if (action === 'rename') requestAnimationFrame(onRename)
                else if (action === 'new-thread') onNew?.()
                else changeThread(thread, action)
              }}
            >
              <Icon />
              <span className="min-w-0">
                {entry.label}
                {entry.disabled ? (
                  <span className="block whitespace-normal text-xs wrap-anywhere">{entry.disabled}</span>
                ) : null}
              </span>
            </MenuItem>
          )
        })}
      </MenuPopup>
    </Menu>
  )
}

function ThreadMenuContent({ state, deps }: { state: ThreadMenuState; deps: ThreadMenuDeps }) {
  const tx = useCopy(threadMenuCopy)

  const changeThread = useChangeThread()
  const { closeDrawer, showChat } = useShell()
  const { target } = state
  const thread = target.kind === 'thread' ? (deps.threads?.find((item) => item.id === target.threadId) ?? null) : null
  const draft =
    target.kind === 'draft' ? (deps.drafts.find((item) => item.projectId === target.projectId) ?? null) : null
  const projectId = thread?.projectId ?? draft?.projectId ?? null
  const access = useDraftAccess(projectId)
  if (!projectId) return null
  const groups = thread
    ? threadMenuModel(thread, busyChildrenByParent(deps.threads).get(thread.id), {
        filtered: deps.filter === thread.projectId,
        canStart: !!access.grant,
        canUnseen: canMarkUnseen(thread),
        canDismiss: thread.parentId === null && isFailed(thread),
      })
    : draftMenuModel()
  const title = thread ? shortTitle(thread.title) : DRAFT_LABEL()

  const run = (action: ThreadMenuAction) => {
    switch (action) {
      case 'rename':
        if (thread) deps.onRename(thread.id)
        return
      case 'pin':
      case 'unpin':
      case 'archive':
      case 'unarchive':
        if (thread) changeThread(thread, action)
        return
      case 'mark-unseen':
        if (thread)
          void markSeen(thread.id, true).then((result) => {
            if (!result.ok) failed(tx.markUnseenFailed, result.error)
          })
        return
      case 'retitle':
        if (thread)
          void retitleThread(thread.id).then((result) => {
            if (!result.ok) failed(tx.retitleFailed, result.error)
          })
        return
      case 'dismiss':
        if (thread)
          void dismissAttention(thread.id).then((result) => {
            if (!result.ok) failed(tx.dismissFailed, result.error)
          })
        return
      case 'only-project':
        deps.onFilter(projectId)
        return
      case 'new-thread':
        if (!access.current()) return
        closeDrawer()
        showChat(true)
        navigate(draftPath(projectId))
        return
      case 'copy-link':
        if (thread) copyWithToast(threadLink(thread.id, location.origin), tx.link)
        return
      case 'delete':
        if (thread) deps.onConfirm({ kind: 'delete', thread })
        return
      case 'discard-draft':
        if (draft) deps.onConfirm({ kind: 'discard', draft, visible: deps.currentDraft === draft.projectId })
        return
    }
  }

  return (
    <>
      <ItemMenuTitle title={title} full={thread?.title ?? DRAFT_LABEL()} />
      <ItemMenuGroups
        groups={groups}
        openedBy={state.openedBy}
        icons={ICONS}
        destructive={DESTRUCTIVE_ACTIONS}
        hrefOf={(action) => (action === 'open-tab' && thread ? threadPath(thread.id) : null)}
        onRun={run}
      />
    </>
  )
}

export function ThreadMenu({
  menu,
  close,
  deps,
}: {
  menu: ThreadMenuState | null
  close: () => void
  deps: ThreadMenuDeps
}) {
  return (
    <ItemMenu menu={menu} close={close} attr={MENU_ATTR}>
      {(state) => <ThreadMenuContent state={state} deps={deps} />}
    </ItemMenu>
  )
}

interface DeleteCheck {
  threadId: string
  worktree: ThreadDeletePreview['worktree']
  leftover: WorktreeLeftover | null
  loaded: boolean
}

function useDeleteCheck(confirm: ThreadConfirm | null) {
  const thread = confirm?.kind === 'delete' ? confirm.thread : null
  const threadId = thread?.worktree ? thread.id : null
  const [check, setCheck] = useState<DeleteCheck | null>(null)
  useEffect(() => {
    if (!threadId) return
    let live = true
    setCheck({ threadId, worktree: null, leftover: null, loaded: false })
    api<ThreadDeletePreview>(`/api/threads/${encodeURIComponent(threadId)}/delete`)
      .then((preview) => {
        if (live)
          setCheck({ threadId, worktree: preview.worktree, leftover: preview.worktree?.leftover ?? null, loaded: true })
      })
      .catch(() => {
        if (live) setCheck({ threadId, worktree: null, leftover: null, loaded: true })
      })
    return () => {
      live = false
    }
  }, [threadId])
  const current = check && check.threadId === threadId ? check : null
  return {
    worktree: current?.worktree ?? null,
    leftover: current?.leftover ?? null,
    checking: threadId !== null && !current?.loaded,
    refused: (leftover: WorktreeLeftover) => setCheck((was) => (was ? { ...was, leftover } : was)),
  }
}

function LeftoverAlert({ leftover }: { leftover: WorktreeLeftover }) {
  const tx = useCopy(threadMenuCopy)

  return (
    <div className="min-h-0 overflow-y-auto px-6 pb-2">
      <Alert variant="warning" data-delete-leftover>
        <TriangleAlert />
        <AlertTitle>{tx.unmerged}</AlertTitle>
        <AlertDescription className="grid gap-2">
          {leftoverRows(leftover).map((row) => (
            <div key={row.key} className="grid gap-1">
              <p className="text-foreground">{row.text}</p>
              <ul className="max-h-28 list-none overflow-y-auto rounded-md bg-muted/72 px-2.5 py-1.5 font-mono text-muted-foreground text-xs leading-5">
                {row.items.map((item) => (
                  <li key={item} className="wrap-anywhere">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </AlertDescription>
      </Alert>
    </div>
  )
}

export function ThreadConfirmDialog({
  confirm,
  onClose,
  currentThread,
}: {
  confirm: ThreadConfirm | null
  onClose: () => void
  currentThread: string | null
}) {
  const tx = useCopy(threadMenuCopy)

  const { showChat } = useShell()
  const [pending, setPending] = useState(false)
  const [shown, setShown] = useState(confirm)
  if (confirm && confirm !== shown) setShown(confirm)
  const check = useDeleteCheck(confirm)
  const text =
    shown?.kind === 'delete'
      ? deleteConfirmText(shortTitle(shown.thread.title), check.worktree)
      : shown?.kind === 'discard'
        ? discardDraftConfirm()
        : null

  const run = async () => {
    if (!confirm) return
    if (confirm.kind === 'discard') {
      discardDraft(confirm.draft, confirm.visible)
      onClose()
      return
    }
    const { thread } = confirm
    setPending(true)
    const result = await deleteThread(
      thread.id,
      () => {
        if (currentThread !== thread.id) return
        showChat(true)
        navigate(draftPath(thread.projectId), { replace: true })
      },
      check.leftover !== null,
    )
    setPending(false)
    if (!result.ok && result.leftover) {
      check.refused(result.leftover)
      return
    }
    onClose()
    if (!result.ok) failed(tx.deleteFailed, result.error)
    else if (result.failure)
      toastManager.add({ title: tx.worktreeDeleteFailed, description: result.failure, type: 'warning' })
  }

  const leftover = shown?.kind === 'delete' ? check.leftover : null
  return (
    <AlertDialog
      open={confirm !== null}
      onOpenChange={(open) => {
        if (!open && !pending) onClose()
      }}
    >
      <AlertDialogPopup data-thread-confirm={shown?.kind}>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg leading-7">{text?.title}</AlertDialogTitle>
          <AlertDialogDescription className="wrap-anywhere">{text?.description}</AlertDialogDescription>
        </AlertDialogHeader>
        {leftover ? <LeftoverAlert leftover={leftover} /> : null}
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" disabled={pending} />}>{tx.cancel}</AlertDialogClose>
          <Button
            variant="destructive"
            onClick={() => void run()}
            disabled={pending || (shown?.kind === 'delete' && check.checking)}
            data-thread-confirm-run
          >
            <Trash2 aria-hidden="true" />
            {shown?.kind === 'discard' ? tx.discard : pending ? tx.deleting : leftover ? tx.deleteAnyway : tx.delete}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
}
