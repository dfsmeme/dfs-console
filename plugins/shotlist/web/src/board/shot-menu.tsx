import { copyOf } from '@dfs/contracts'
import { BookmarkMenuEntry } from '@dfs/ui/components/bookmark-button'
import { ItemMenu, ItemMenuEntry, ItemMenuTitle } from '@dfs/ui/components/item-menu'
import { ContextMenuGroup, ContextMenuSeparator } from '@dfs/ui/components/ui/context-menu'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { copyText } from '@dfs/ui/lib/clipboard'
import { useCopy } from '@dfs/ui/lib/language'
import type { useContextMenu } from '@dfs/ui/lib/use-context-menu'
import {
  Clapperboard,
  Copy,
  Eye,
  LayoutList,
  MessageSquarePlus,
  MessageSquareText,
  PanelRight,
  PencilRuler,
  Square,
  SquareCheck,
  X,
} from 'lucide-react'
import type { ShotListState, ShotView } from '../../../shared/api'
import { shotMenuCopy } from '../copy/board/shot-menu'
import { shotPanels, shotSource } from './format'
import { openInEditor, openPanel } from './open'
import { panelCode, shotCode } from './shot-names'

export interface ShotMenuDeps {
  state: ShotListState
  selected: ReadonlySet<string>
  showingPicked: boolean
  onOpen: (id: string) => void
  onComment: (ids: readonly string[]) => void
  onDesign: (ids: readonly string[]) => void
  onSelect: (id: string, checked: boolean) => void
  onOnly: () => void
  onClear: () => void
  onRefer: ((ids: readonly string[]) => void) | null
}

function copyId(id: string) {
  void copyText(id).then((copied) =>
    toastManager.add(
      copied
        ? { type: 'success', title: copyOf(shotMenuCopy).copied, description: id }
        : { type: 'error', title: copyOf(shotMenuCopy).copyFailed, description: id },
    ),
  )
}

function SingleMenu({ shot, deps }: { shot: ShotView; deps: ShotMenuDeps }) {
  const tx = useCopy(shotMenuCopy)

  const selected = deps.selected.has(shot.id)
  return (
    <>
      <ItemMenuTitle title={shotCode(shot.number - 1)} />
      <ContextMenuSeparator />
      <ContextMenuGroup>
        {deps.onRefer ? (
          <ItemMenuEntry
            icon={MessageSquarePlus}
            label={tx.refer}
            action="refer"
            onRun={() => deps.onRefer?.([shot.id])}
          />
        ) : null}
        <BookmarkMenuEntry source={shotSource(shot.id)} />
        <ItemMenuEntry
          icon={MessageSquareText}
          label={tx.addNote}
          action="comment"
          onRun={() => deps.onComment([shot.id])}
        />
        <ItemMenuEntry icon={PencilRuler} label={tx.redraw} action="design" onRun={() => deps.onDesign([shot.id])} />
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ItemMenuEntry icon={PanelRight} label={tx.details} action="open" onRun={() => deps.onOpen(shot.id)} />
        <ItemMenuEntry icon={Clapperboard} label={tx.watch} action="watch" onRun={() => openInEditor(shot.id)} />
        {shotPanels(deps.state, shot).map((panel) => (
          <ItemMenuEntry
            key={panel.id}
            icon={LayoutList}
            label={tx.openPanel(panelCode(panel.number - 1))}
            action="panel"
            onRun={() => openPanel(panel.id)}
          />
        ))}
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ItemMenuEntry
          icon={selected ? Square : SquareCheck}
          label={selected ? tx.unpick : tx.pick}
          action="select"
          onRun={() => deps.onSelect(shot.id, !selected)}
        />
        <ItemMenuEntry icon={Copy} label={tx.copyId} action="copy-id" onRun={() => copyId(shot.id)} />
      </ContextMenuGroup>
    </>
  )
}

function GroupMenu({ deps }: { deps: ShotMenuDeps }) {
  const tx = useCopy(shotMenuCopy)

  const ids = [...deps.selected]
  const shots = deps.state.shots.filter((shot) => deps.selected.has(shot.id)).map((shot) => shot.id)
  return (
    <>
      <ItemMenuTitle title={tx.pickedCount(ids.length)} />
      <ContextMenuSeparator />
      <ContextMenuGroup>
        {deps.onRefer ? (
          <ItemMenuEntry icon={MessageSquarePlus} label={tx.refer} action="refer" onRun={() => deps.onRefer?.(ids)} />
        ) : null}
        <ItemMenuEntry
          icon={MessageSquareText}
          label={tx.addNotes(ids.length)}
          action="comment"
          onRun={() => deps.onComment(ids)}
        />
        {shots.length ? (
          <ItemMenuEntry
            icon={PencilRuler}
            label={tx.redrawCount(shots.length)}
            action="design"
            onRun={() => deps.onDesign(shots)}
          />
        ) : null}
        <ItemMenuEntry
          icon={Eye}
          label={tx.browse}
          action="only"
          disabled={deps.showingPicked ? tx.browsing : null}
          onRun={deps.onOnly}
        />
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ItemMenuEntry icon={X} label={tx.clear} action="clear" onRun={deps.onClear} />
      </ContextMenuGroup>
    </>
  )
}

export function ShotMenu({ menu, deps }: { menu: ReturnType<typeof useContextMenu>; deps: ShotMenuDeps }) {
  return (
    <ItemMenu menu={menu.menu} close={menu.close} focusBack={menu.focusBack} testId="shot">
      {(state) => {
        const id = state.value
        if (deps.selected.size > 1 && deps.selected.has(id)) return <GroupMenu deps={deps} />
        const shot = deps.state.shots.find((candidate) => candidate.id === id)
        return shot ? <SingleMenu shot={shot} deps={deps} /> : null
      }}
    </ItemMenu>
  )
}
