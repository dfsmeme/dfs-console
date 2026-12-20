import { bothOf, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import type { ThreadSummary, WorktreeLeftover } from '../../../shared/api'
import { type BlockedAction, busyChildrenReason, busyReason } from '../../../shared/thread-actions'
import { threadMenuCopy } from '../copy/lib/thread-menu'
import { type MenuEntry, menuEntry } from './context-menu'
import { threadPath } from './routes'

export type ThreadMenuAction =
  | 'open-tab'
  | 'rename'
  | 'retitle'
  | 'pin'
  | 'unpin'
  | 'mark-unseen'
  | 'only-project'
  | 'new-thread'
  | 'copy-link'
  | 'dismiss'
  | 'archive'
  | 'unarchive'
  | 'delete'
  | 'discard-draft'

export type ThreadMenuEntry = MenuEntry<ThreadMenuAction>

export type ThreadMenuTarget = { kind: 'thread'; threadId: string } | { kind: 'draft'; projectId: string }

export const THREAD_MENU_LABELS: Record<ThreadMenuAction, LocalizedText> = {
  'open-tab': bothOf(threadMenuCopy, 'openTab'),
  rename: bothOf(threadMenuCopy, 'rename'),
  retitle: bothOf(threadMenuCopy, 'retitle'),
  pin: bothOf(threadMenuCopy, 'pin'),
  unpin: bothOf(threadMenuCopy, 'unpin'),
  'mark-unseen': bothOf(threadMenuCopy, 'markUnseen'),
  'only-project': bothOf(threadMenuCopy, 'onlyProject'),
  'new-thread': bothOf(threadMenuCopy, 'newThread'),
  'copy-link': bothOf(threadMenuCopy, 'copyLink'),
  dismiss: bothOf(threadMenuCopy, 'dismiss'),
  archive: bothOf(threadMenuCopy, 'archive'),
  unarchive: bothOf(threadMenuCopy, 'unarchive'),
  delete: bothOf(threadMenuCopy, 'delete'),
  'discard-draft': bothOf(threadMenuCopy, 'discardDraft'),
}

export const DESTRUCTIVE_ACTIONS: ReadonlySet<ThreadMenuAction> = new Set(['delete', 'discard-draft'])

export const DRAFT_LABEL = (): string => copyOf(threadMenuCopy).draft
export const MENU_ATTR = 'data-thread-menu'

function entry(action: ThreadMenuAction, disabled: string | null = null): ThreadMenuEntry {
  return menuEntry(action, localized(THREAD_MENU_LABELS[action]), disabled)
}

export function busyChildrenByParent(threads: readonly ThreadSummary[] | null) {
  const busy = new Map<string, string[]>()
  const parents = new Map(threads?.map((thread) => [thread.id, thread.parentId]))
  for (const thread of threads ?? []) {
    if (thread.state === 'idle' || !thread.parentId) continue
    const seen = new Set([thread.id])
    let parent: string | null | undefined = thread.parentId
    while (parent && !seen.has(parent)) {
      seen.add(parent)
      const titles = busy.get(parent)
      if (titles) titles.push(thread.title)
      else busy.set(parent, [thread.title])
      parent = parents.get(parent)
    }
  }
  return busy
}

function blocked(state: ThreadSummary['state'], action: BlockedAction, busyChildren: readonly string[]) {
  return busyReason(state, action) ?? busyChildrenReason(busyChildren, action)
}

export function canCloseThread(thread: ThreadSummary, busyChildren: readonly string[] = []) {
  return !thread.archived && thread.historyThrough === undefined && !blocked(thread.state, 'archive', busyChildren)
}

export interface ThreadMenuFacts {
  filtered?: boolean
  canStart?: boolean
  canUnseen?: boolean
  canDismiss?: boolean
}

export function threadMenuModel(
  thread: Pick<ThreadSummary, 'state' | 'pinned' | 'archived'>,
  busyChildren: readonly string[] = [],
  facts: ThreadMenuFacts = {},
): ThreadMenuEntry[][] {
  return [
    [entry('open-tab')],
    thread.archived
      ? [entry('rename')]
      : [
          entry('rename'),
          entry('retitle'),
          entry(thread.pinned ? 'unpin' : 'pin'),
          ...(facts.canUnseen ? [entry('mark-unseen')] : []),
        ],
    [
      ...(facts.filtered ? [] : [entry('only-project')]),
      ...(facts.canStart === false ? [] : [entry('new-thread')]),
      entry('copy-link'),
    ],
    [
      ...(facts.canDismiss ? [entry('dismiss')] : []),
      thread.archived ? entry('unarchive') : entry('archive', blocked(thread.state, 'archive', busyChildren)),
      entry('delete', blocked(thread.state, 'delete', busyChildren)),
    ],
  ]
}

export function draftMenuModel(): ThreadMenuEntry[][] {
  return [[entry('discard-draft')]]
}

export function menuTargetValue(target: ThreadMenuTarget) {
  return target.kind === 'thread' ? `thread:${target.threadId}` : `draft:${target.projectId}`
}

export function parseMenuTarget(value: string | null | undefined): ThreadMenuTarget | null {
  if (!value) return null
  const split = value.indexOf(':')
  const kind = value.slice(0, split)
  const id = value.slice(split + 1)
  if (split < 0 || !id) return null
  if (kind === 'thread') return { kind: 'thread', threadId: id }
  if (kind === 'draft') return { kind: 'draft', projectId: id }
  return null
}

export function threadLink(threadId: string, origin: string) {
  return new URL(threadPath(threadId), origin).href
}

export function deleteConfirmText(title: string, worktree: { branch: string; removed: boolean } | null = null) {
  return {
    title: copyOf(threadMenuCopy).deleteTitle(title),
    description: worktree?.removed
      ? copyOf(threadMenuCopy).deleteWorktree(worktree.branch)
      : copyOf(threadMenuCopy).deletePlain,
  }
}

function withMore(items: readonly string[], count: number) {
  return count > items.length ? [...items, copyOf(threadMenuCopy).andMore(count)] : [...items]
}

export function leftoverRows(leftover: WorktreeLeftover) {
  return [
    ...(leftover.commitCount
      ? [
          {
            key: 'commits',
            text: copyOf(threadMenuCopy).commits(leftover.commitCount),
            items: withMore(leftover.commits, leftover.commitCount),
          },
        ]
      : []),
    ...(leftover.uncommittedCount
      ? [
          {
            key: 'uncommitted',
            text: copyOf(threadMenuCopy).uncommitted(leftover.uncommittedCount),
            items: withMore(leftover.uncommitted, leftover.uncommittedCount),
          },
        ]
      : []),
  ]
}

export function discardDraftConfirm() {
  return { title: copyOf(threadMenuCopy).discardTitle, description: copyOf(threadMenuCopy).discardDesc }
}
