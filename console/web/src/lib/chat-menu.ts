import { copyOf, ProjectId } from '@dfs/contracts'
import { DESKTOP_BRIDGE, type DesktopBridge, type FileReveal } from '@dfs/contracts/desktop'
import type { LocatedFile } from '../../../shared/api'
import { rawFileType } from '../../../shared/raw-files'
import { chatMenuCopy } from '../copy/lib/chat-menu'
import { type MenuEntry, menuEntry } from './context-menu'
import { baseNameOf } from './file-links'
import { toolLabel, unwrapShell, type WorkItem } from './work-log'

export const CHAT_MENU_ATTR = 'data-chat-menu'

export type ChatMenuAction =
  | 'copy'
  | 'fill'
  | 'copy-text'
  | 'copy-markdown'
  | 'open-panel'
  | 'open-raw'
  | 'reveal-file'
  | 'open-tab'
  | 'copy-path'
  | 'copy-link'
  | 'toggle'
  | 'undo'
  | 'diff'
  | 'open-plugin'
  | 'remove'
  | 'copy-all'
  | 'copy-step'

type Entry = MenuEntry<ChatMenuAction>

function entry(action: ChatMenuAction, label: string, disabled: string | null = null): Entry {
  return menuEntry(action, label, disabled)
}

export const NO_WORDS = (): string => copyOf(chatMenuCopy).noWords
export const FILE_PENDING = (): string => copyOf(chatMenuCopy).filePending
export const FILE_OUTSIDE = (): string => copyOf(chatMenuCopy).fileOutside
export const FILE_MISSING = (): string => copyOf(chatMenuCopy).fileMissing
export const FILE_GONE = (): string => copyOf(chatMenuCopy).fileGone
export const FILE_IS_DIR = (): string => copyOf(chatMenuCopy).fileIsDir
export const PLUGINS_PENDING = (): string => copyOf(chatMenuCopy).pluginsPending
export const NO_WINDOW_FOR_FILE = (): string => copyOf(chatMenuCopy).noWindow
export const UNDO_RUNNING = (): string => copyOf(chatMenuCopy).undoRunning
export const UNDO_DONE = (): string => copyOf(chatMenuCopy).undoDone
export const UNDO_NOT_LATEST = (): string => copyOf(chatMenuCopy).undoNotLatest

export function messageMenuModel(words: string, composerHasText: boolean, cards = 0): Entry[][] {
  const empty = words.trim() ? null : NO_WORDS()
  return [
    [
      entry('copy', copyOf(chatMenuCopy).copy, empty),
      entry(
        'fill',
        composerHasText ? copyOf(chatMenuCopy).append : copyOf(chatMenuCopy).fill,
        cards > 0 ? null : empty,
      ),
    ],
  ]
}

export function replyMenuModel(): Entry[][] {
  return [[entry('copy-text', copyOf(chatMenuCopy).copy), entry('copy-markdown', copyOf(chatMenuCopy).copyMarkdown)]]
}

function fileBlocker(located: LocatedFile | null, missing: string, outside: string) {
  if (!located) return FILE_PENDING()
  if (located.state === 'outside') return outside
  if (located.state === 'missing') return missing
  return null
}

function fileOpenBlocker(located: LocatedFile | null, opens: boolean, pluginsKnown: boolean, missing = FILE_MISSING()) {
  const blocked = fileBlocker(located, missing, FILE_OUTSIDE())
  if (blocked || opens) return blocked
  if (located?.state === 'dir') return FILE_IS_DIR()
  return pluginsKnown ? NO_WINDOW_FOR_FILE() : PLUGINS_PENDING()
}

function opensInBrowser(located: LocatedFile | null) {
  return located?.state === 'file' && rawFileType(located.path) !== null
}

export function fileReveal(projectId: string) {
  const bridge = (globalThis as { [DESKTOP_BRIDGE]?: DesktopBridge })[DESKTOP_BRIDGE]
  return ProjectId.safeParse(projectId).success ? bridge?.revealFile : undefined
}

function fileGroups(
  open: Entry[],
  located: LocatedFile | null,
  platform?: FileReveal['platform'],
  missing = FILE_MISSING(),
): Entry[][] {
  const copy = copyOf(chatMenuCopy)
  if (platform && located?.state !== 'dir') {
    open.push(entry('reveal-file', copy.reveal[platform], fileBlocker(located, missing, copy.outsideProject)))
  }
  return [open, [entry('copy-path', copy.copyPath)]]
}

export function fileLinkMenuModel(
  located: LocatedFile | null,
  opens: boolean,
  pluginsKnown: boolean,
  platform?: FileReveal['platform'],
): Entry[][] {
  const open = [entry('open-panel', copyOf(chatMenuCopy).openPanel, fileOpenBlocker(located, opens, pluginsKnown))]
  if (opensInBrowser(located)) open.push(entry('open-raw', copyOf(chatMenuCopy).openOriginal))
  return fileGroups(open, located, platform)
}

export function viewLinkMenuModel(problem: string | null): Entry[][] {
  return [
    [entry('open-panel', copyOf(chatMenuCopy).openPanel, problem), entry('open-tab', copyOf(chatMenuCopy).openNewTab)],
    [entry('copy-link', copyOf(chatMenuCopy).copyLink)],
  ]
}

export function webLinkMenuModel(): Entry[][] {
  return [[entry('open-tab', copyOf(chatMenuCopy).openNewTab)], [entry('copy-link', copyOf(chatMenuCopy).copyLink)]]
}

export function undoBlocker(undoable: boolean, undone: boolean, running: boolean) {
  if (undone) return UNDO_DONE()
  if (undoable) return null
  return running ? UNDO_RUNNING() : UNDO_NOT_LATEST()
}

export function changesMenuModel(open: boolean, undo: string | null): Entry[][] {
  return [
    [entry('toggle', open ? copyOf(chatMenuCopy).collapse : copyOf(chatMenuCopy).expand)],
    [entry('undo', copyOf(chatMenuCopy).undoTurn, undo)],
  ]
}

export function changedFileMenuModel(
  open: boolean,
  located: LocatedFile | null,
  opens: boolean,
  pluginsKnown: boolean,
  platform?: FileReveal['platform'],
): Entry[][] {
  const copy = copyOf(chatMenuCopy)
  return fileGroups(
    [
      entry('diff', open ? copy.hideChanges : copy.showChanges),
      entry('open-panel', copy.openCurrentFile, fileOpenBlocker(located, opens, pluginsKnown, FILE_GONE())),
    ],
    located,
    platform,
    FILE_GONE(),
  )
}

export function changedPluginMenuModel(name: string, open: boolean, problem: string | null): Entry[][] {
  return [
    [
      entry('toggle', open ? copyOf(chatMenuCopy).collapse : copyOf(chatMenuCopy).expand),
      entry('open-plugin', copyOf(chatMenuCopy).openWindow(name), problem),
    ],
  ]
}

export function handoffMenuModel(open: boolean, inComposer: boolean): Entry[][] {
  return [
    [entry('toggle', open ? copyOf(chatMenuCopy).hideFull : copyOf(chatMenuCopy).showFull)],
    [inComposer ? entry('remove', copyOf(chatMenuCopy).remove) : entry('copy-all', copyOf(chatMenuCopy).copyFull)],
  ]
}

export function workStepMenuModel(): Entry[][] {
  return [[entry('copy-step', copyOf(chatMenuCopy).copyStep)]]
}

export function workStepText(item: WorkItem) {
  switch (item.type) {
    case 'command':
      return unwrapShell(item.command)
    case 'file_change':
      return item.changes.map((change) => change.path).join('\n')
    case 'file_read':
      return item.target
    case 'tool':
      return item.input.trim() ? `${item.name}\n${item.input}` : item.name
    case 'reasoning':
      return item.text
  }
}

export function workStepTitle(item: WorkItem) {
  switch (item.type) {
    case 'command':
      return unwrapShell(item.command)
    case 'file_change':
      return (
        item.changes.map((change) => baseNameOf(change.path)).join(copyOf(chatMenuCopy).listSeparator) ||
        copyOf(chatMenuCopy).editFiles
      )
    case 'file_read':
      return baseNameOf(item.target)
    case 'tool':
      return toolLabel(item)
    case 'reasoning':
      return copyOf(chatMenuCopy).thinking
  }
}

export function absoluteLink(href: string, origin: string) {
  try {
    return new URL(href, origin).href
  } catch {
    return href
  }
}
