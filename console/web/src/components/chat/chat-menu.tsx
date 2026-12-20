import { type CitationSource, copyOf } from '@dfs/contracts'
import { toastManager } from '@dfs/ui/components/ui/toast'
import {
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  ExternalLink,
  FileCode,
  FileDiff,
  FolderOpen,
  Link2,
  type LucideIcon,
  PanelRight,
  TextCursorInput,
  Trash2,
  Undo2,
} from 'lucide-react'
import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import {
  absoluteLink,
  CHAT_MENU_ATTR,
  type ChatMenuAction,
  changedFileMenuModel,
  changedPluginMenuModel,
  changesMenuModel,
  fileLinkMenuModel,
  fileReveal,
  handoffMenuModel,
  messageMenuModel,
  replyMenuModel,
  viewLinkMenuModel,
  webLinkMenuModel,
  workStepMenuModel,
  workStepText,
  workStepTitle,
} from '@/lib/chat-menu'
import { baseNameOf, copiedPath, type FileLink, withLine } from '@/lib/file-links'
import { useGlobalPlugins } from '@/lib/global-plugins'
import { locateFile } from '@/lib/located-files'
import { openProjectFile, projectFileOpenRequest } from '@/lib/project-files/open'
import { useProjectEntry } from '@/lib/project-plugins'
import { usePathname } from '@/lib/router'
import { openViewRequest } from '@/lib/view-bridge'
import { viewLinkProblem } from '@/lib/view-open'
import type { WorkItem } from '@/lib/work-log'
import type { LocatedFile } from '../../../../shared/api'
import { rawFilePath } from '../../../../shared/raw-files'
import { chatMenuCopy } from '../../copy/components/chat/chat-menu'
import { useCopy } from '../../lib/language'
import {
  copyWithToast,
  ItemMenu,
  ItemMenuGroups,
  type ItemMenuState,
  ItemMenuTitle,
  menuRowOf,
  useItemMenu,
} from '../item-menu'

export type ChatMenuTarget =
  | { kind: 'message'; words: string; cards?: RefillCard[] }
  | { kind: 'reply'; markdown: string }
  | { kind: 'file-link'; link: FileLink; resolved: string | null }
  | { kind: 'view-link'; href: string; label: string; problem: string | null }
  | { kind: 'web-link'; href: string; label: string }
  | { kind: 'changes'; title: string; open: boolean; undo: string | null; toggle: () => void; ask: () => void }
  | { kind: 'changed-file'; path: string; open: boolean; toggle: () => void }
  | { kind: 'changed-plugin'; plugin: string; name: string; open: boolean; toggle: () => void }
  | { kind: 'handoff'; title: string; text: string; open: boolean; toggle: () => void; remove: (() => void) | null }
  | { kind: 'step'; item: WorkItem }

type Rows = Map<string, () => ChatMenuTarget | null>

const ChatMenuRows = createContext<Rows | null>(null)

export function useChatMenu(target: ChatMenuTarget | null) {
  const rows = useContext(ChatMenuRows)
  const id = useId()
  const latest = useRef(target)
  latest.current = target
  useEffect(() => {
    if (!rows) return
    rows.set(id, () => latest.current)
    return () => {
      rows.delete(id)
    }
  }, [rows, id])
  return rows && target ? { [CHAT_MENU_ATTR]: id } : {}
}

export const CHAT_MENU_OPEN = 'data-[menu-open=true]:bg-accent'
export const CHAT_MENU_LINK = '[-webkit-touch-callout:none] data-[menu-open=true]:bg-accent'
export const CHAT_MENU_ROW = '[-webkit-touch-callout:none] pointer-coarse:select-none data-[menu-open=true]:bg-accent'

const ICONS: Record<ChatMenuAction, LucideIcon> = {
  copy: Copy,
  fill: TextCursorInput,
  'copy-text': Copy,
  'copy-markdown': FileCode,
  'open-panel': PanelRight,
  'open-raw': ExternalLink,
  'reveal-file': FolderOpen,
  'open-tab': ExternalLink,
  'copy-path': Copy,
  'copy-link': Link2,
  toggle: ChevronsUpDown,
  undo: Undo2,
  diff: FileDiff,
  'open-plugin': PanelRight,
  remove: Trash2,
  'copy-all': Copy,
  'copy-step': Copy,
}

const DESTRUCTIVE = new Set<ChatMenuAction>(['remove', 'undo'])

function toggleIcons(open: boolean): Record<ChatMenuAction, LucideIcon> {
  return open ? { ...ICONS, toggle: ChevronsDownUp, diff: ChevronsDownUp } : ICONS
}

export interface RefillCard {
  title: string
  text: string
  source?: CitationSource
}

export interface ComposerAccess {
  hasText: boolean
  fill: (text: string, cards?: readonly RefillCard[]) => void
}

function useFreshLocated(projectId: string, path: string) {
  const [located, setLocated] = useState<LocatedFile | null>(null)
  useEffect(() => {
    let live = true
    void locateFile(projectId, path, true).then((file) => {
      if (live) setLocated(file ?? { state: 'missing', path })
    })
    return () => {
      live = false
    }
  }, [projectId, path])
  return located
}

function renderedText(element: HTMLElement | null) {
  const selection = document.getSelection()
  if (!element || !selection) return null
  const saved = Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index))
  const range = document.createRange()
  range.selectNodeContents(element)
  selection.removeAllRanges()
  selection.addRange(range)
  const text = selection.toString().trim()
  selection.removeAllRanges()
  for (const kept of saved) selection.addRange(kept)
  return text || null
}

function openFailed(error: string) {
  toastManager.add({ title: copyOf(chatMenuCopy).openFailed, description: error, type: 'error' })
}

function FileMenu({
  menu,
  projectId,
  owner,
  path,
  title,
  line,
  changed,
  row,
}: {
  menu: ItemMenuState<ChatMenuTarget>
  projectId: string
  owner: string
  path: string
  title: string
  line: string | null
  changed: Extract<ChatMenuTarget, { kind: 'changed-file' }> | null
  row: () => HTMLElement | null
}) {
  const tx = useCopy(chatMenuCopy)

  const located = useFreshLocated(projectId, path)
  const { plugins } = useProjectEntry(projectId)
  const request = projectFileOpenRequest(plugins, projectId, located)
  const reveal = fileReveal(projectId)
  const groups = changed
    ? changedFileMenuModel(changed.open, located, request !== null, plugins !== null, reveal?.platform)
    : fileLinkMenuModel(located, request !== null, plugins !== null, reveal?.platform)
  const showFile = async () => {
    if (!reveal || located?.state !== 'file') return
    const expected = menu.target.kind === 'file-link' ? menu.target.resolved : path
    const page = location.pathname
    const matches = expected === null || expected === located.path
    const shown = matches && (await reveal.show(projectId, located.path).catch(() => false))
    if (!shown && location.pathname === page) toastManager.add({ title: tx.revealFailed, type: 'error' })
  }
  const run = (action: ChatMenuAction) => {
    if (action === 'diff') changed?.toggle()
    else if (action === 'copy-path') copyWithToast(changed ? path : copiedPath(located, { path, line }), tx.path)
    else if (action === 'reveal-file') void showFile()
    else if (action === 'open-panel') {
      if (!changed) row()?.click()
      else if (request) {
        const error = openProjectFile(owner, projectId, request, located?.state === 'file' ? located.path : null)
        if (error) openFailed(error)
      }
    }
  }
  return (
    <>
      <ItemMenuTitle
        title={title}
        full={withLine(located && located.state !== 'missing' ? located.path : path, line)}
      />
      <ItemMenuGroups
        groups={groups}
        openedBy={menu.openedBy}
        icons={toggleIcons(changed?.open ?? false)}
        hrefOf={(action) =>
          action === 'open-raw' && located?.state === 'file' ? rawFilePath(projectId, located.path) : null
        }
        onRun={run}
      />
    </>
  )
}

function PluginMenu({
  menu,
  target,
  projectId,
  owner,
}: {
  menu: ItemMenuState<ChatMenuTarget>
  target: Extract<ChatMenuTarget, { kind: 'changed-plugin' }>
  projectId: string
  owner: string
}) {
  const { plugins } = useProjectEntry(projectId)
  const globals = useGlobalPlugins()
  const request = { plugin: target.plugin, project: projectId }
  const problem = viewLinkProblem(request, projectId, plugins, globals)
  const run = (action: ChatMenuAction) => {
    if (action === 'toggle') target.toggle()
    else if (action === 'open-plugin') {
      const error = openViewRequest(owner, request)
      if (error) openFailed(error)
    }
  }
  return (
    <>
      <ItemMenuTitle title={target.name} />
      <ItemMenuGroups
        groups={changedPluginMenuModel(target.name, target.open, problem)}
        openedBy={menu.openedBy}
        icons={toggleIcons(target.open)}
        onRun={run}
      />
    </>
  )
}

function ChatMenuContent({
  menu,
  projectId,
  owner,
  composer,
  row,
}: {
  menu: ItemMenuState<ChatMenuTarget>
  projectId: string
  owner: string
  composer: ComposerAccess
  row: () => HTMLElement | null
}) {
  const tx = useCopy(chatMenuCopy)

  const target = menu.target
  const groups = (groups: ReturnType<typeof replyMenuModel>, run: (action: ChatMenuAction) => void, open = false) => (
    <ItemMenuGroups
      groups={groups}
      openedBy={menu.openedBy}
      icons={toggleIcons(open)}
      destructive={DESTRUCTIVE}
      onRun={run}
    />
  )
  switch (target.kind) {
    case 'message':
      return (
        <>
          <ItemMenuTitle title={tx.sentMessage} full={target.words} />
          {groups(messageMenuModel(target.words, composer.hasText, target.cards?.length ?? 0), (action) => {
            if (action === 'copy') copyWithToast(target.words, tx.message)
            else if (action === 'fill') composer.fill(target.words, target.cards)
          })}
        </>
      )
    case 'reply':
      return (
        <>
          <ItemMenuTitle title={tx.agentReply} />
          {groups(replyMenuModel(), (action) => {
            if (action === 'copy-markdown') copyWithToast(target.markdown, tx.replyMarkdown)
            else if (action === 'copy-text') copyWithToast(renderedText(row()) ?? target.markdown, tx.reply)
          })}
        </>
      )
    case 'file-link':
      return (
        <FileMenu
          menu={menu}
          projectId={projectId}
          owner={owner}
          path={target.link.path}
          line={target.link.line}
          title={withLine(baseNameOf(target.link.path), target.link.line)}
          changed={null}
          row={row}
        />
      )
    case 'changed-file':
      return (
        <FileMenu
          menu={menu}
          projectId={projectId}
          owner={owner}
          path={target.path}
          line={null}
          title={baseNameOf(target.path)}
          changed={target}
          row={row}
        />
      )
    case 'view-link':
      return (
        <>
          <ItemMenuTitle title={target.label || target.href} full={absoluteLink(target.href, location.origin)} />
          <ItemMenuGroups
            groups={viewLinkMenuModel(target.problem)}
            openedBy={menu.openedBy}
            icons={ICONS}
            hrefOf={(action) => (action === 'open-tab' ? absoluteLink(target.href, location.origin) : null)}
            onRun={(action) => {
              if (action === 'open-panel') row()?.click()
              else if (action === 'copy-link') copyWithToast(absoluteLink(target.href, location.origin), tx.link)
            }}
          />
        </>
      )
    case 'web-link':
      return (
        <>
          <ItemMenuTitle title={target.label || target.href} full={target.href} />
          <ItemMenuGroups
            groups={webLinkMenuModel()}
            openedBy={menu.openedBy}
            icons={ICONS}
            hrefOf={(action) => (action === 'open-tab' ? target.href : null)}
            onRun={(action) => {
              if (action === 'copy-link') copyWithToast(absoluteLink(target.href, location.origin), tx.link)
            }}
          />
        </>
      )
    case 'changes':
      return (
        <>
          <ItemMenuTitle title={target.title} />
          {groups(
            changesMenuModel(target.open, target.undo),
            (action) => {
              if (action === 'toggle') target.toggle()
              else if (action === 'undo') target.ask()
            },
            target.open,
          )}
        </>
      )
    case 'changed-plugin':
      return <PluginMenu menu={menu} target={target} projectId={projectId} owner={owner} />
    case 'handoff':
      return (
        <>
          <ItemMenuTitle title={target.title} />
          {groups(
            handoffMenuModel(target.open, target.remove !== null),
            (action) => {
              if (action === 'toggle') target.toggle()
              else if (action === 'remove') target.remove?.()
              else if (action === 'copy-all') copyWithToast(target.text, tx.cardText)
            },
            target.open,
          )}
        </>
      )
    case 'step':
      return (
        <>
          <ItemMenuTitle title={workStepTitle(target.item)} />
          {groups(workStepMenuModel(), () => copyWithToast(workStepText(target.item), tx.steps))}
        </>
      )
  }
}

interface ChatMenuProps {
  root: RefObject<HTMLElement | null>
  projectId: string
  owner: string
  composer: ComposerAccess
}

export function ChatMenuScope({ children, ...props }: ChatMenuProps & { children: ReactNode }) {
  const [rows] = useState<Rows>(() => new Map())
  const pathname = usePathname()
  return (
    <ChatMenuRows.Provider value={rows}>
      <ChatMenu key={JSON.stringify([props.projectId, props.owner, pathname])} {...props} />
      {children}
    </ChatMenuRows.Provider>
  )
}

function ChatMenu({ root, projectId, owner, composer }: ChatMenuProps) {
  const rows = useContext(ChatMenuRows)
  const parse = useCallback((value: string) => rows?.get(value)?.() ?? null, [rows])
  const { menu, close } = useItemMenu(CHAT_MENU_ATTR, parse, root)
  return (
    <ItemMenu menu={menu} close={close} attr={CHAT_MENU_ATTR} root={root}>
      {(shown) => (
        <ChatMenuContent
          menu={shown}
          projectId={projectId}
          owner={owner}
          composer={composer}
          row={() => menuRowOf(CHAT_MENU_ATTR, shown.value, root)}
        />
      )}
    </ItemMenu>
  )
}
