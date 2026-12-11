import { copyOf, listSeparator } from '@dfs/contracts'
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  Headphones,
  History,
  Link2,
  Maximize2,
  MessageSquarePlus,
  MessageSquareText,
  Palette,
  PanelRight,
  PencilRuler,
  Plus,
  Scissors,
  Square,
  SquareCheck,
  Trash2,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { ItemMenu, ItemMenuEntry, ItemMenuTitle } from '@/components/item-menu'
import {
  ContextMenuGroup,
  ContextMenuGroupLabel,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubPopup,
  ContextMenuSubTrigger,
} from '@/components/ui/context-menu'
import { toastManager } from '@/components/ui/toast'
import { copyText } from '@/lib/clipboard'
import { MENU_EDGE } from '@/lib/context-menu'
import { useArmed } from '@/lib/use-armed'
import type { useContextMenu } from '@/lib/use-context-menu'
import type { PanelView } from '../../../shared/api'
import { panelMenuCopy } from '../copy/board/panel-menu'
import { useCopy } from '../lib/language'
import { allShots, type FoundShot, findShot, titleAt } from './format'
import type { ItemDialog } from './item-dialogs'
import {
  backwardTarget,
  drillsIntoSubmenu,
  forwardTarget,
  menuForGroup,
  moveAfterOps,
  moveTargets,
} from './panel-menu-model'
import { hasTakes, NO_TAKES } from './takes'
import type { BoardWrite } from './use-board'

export interface PanelMenuDeps {
  panels: readonly PanelView[]
  selected: ReadonlySet<string>
  showingPicked: boolean
  readOnlyReason: string | null
  write: BoardWrite
  onOpen: (id: string) => void
  onDialog: (dialog: ItemDialog) => void
  onComment: (ids: readonly string[]) => void
  onWatch: (shot: string) => void
  onDesign: (ids: readonly string[]) => void
  onAdd: (after: string) => void
  onSelect: (id: string, checked: boolean) => void
  onOnly: () => void
  onClear: () => void
  onRemoved: (id: string) => void
  onRefer: ((id: string) => void) | null
}

const MOVE_AFTER = (): string => copyOf(panelMenuCopy).moveAfter

function copyId(id: string, what = copyOf(panelMenuCopy).panelWord) {
  void copyText(id).then((copied) =>
    toastManager.add(
      copied
        ? { type: 'success', title: copyOf(panelMenuCopy).copied(what), description: id }
        : { type: 'error', title: copyOf(panelMenuCopy).copyFailed, description: id },
    ),
  )
}

function SingleMenu({ panel, deps }: { panel: PanelView; deps: PanelMenuDeps }) {
  const tx = useCopy(panelMenuCopy)

  const remove = useArmed()
  const { panels, write } = deps
  const at = panels.indexOf(panel)
  const locked = deps.readOnlyReason ? tx.readOnly(deps.readOnlyReason) : null
  const forward = forwardTarget(panels, panel.id)
  const backward = backwardTarget(panels, panel.id)
  const selected = deps.selected.has(panel.id)
  return (
    <>
      <ItemMenuTitle title={titleAt(panel, at)} />
      <ContextMenuSeparator />
      <ContextMenuGroup>
        {deps.onRefer ? (
          <ItemMenuEntry
            icon={MessageSquarePlus}
            label={tx.refer}
            action="refer"
            onRun={() => deps.onRefer?.(panel.id)}
          />
        ) : null}
        <ItemMenuEntry
          icon={MessageSquareText}
          label={tx.addNote}
          action="comment"
          onRun={() => deps.onComment([panel.id])}
        />
        <ItemMenuEntry icon={PencilRuler} label={tx.design} action="design" onRun={() => deps.onDesign([panel.id])} />
        <ItemMenuEntry
          icon={Headphones}
          label={tx.listen}
          action="takes"
          disabled={hasTakes([panel]) ? null : NO_TAKES()}
          onRun={() => deps.onDialog({ kind: 'takes', scope: { kind: 'panels', panels: [panel.id] } })}
        />
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ItemMenuEntry
          icon={Link2}
          label={tx.link}
          action="materials"
          onRun={() => deps.onDialog({ kind: 'materials', panel: panel.id })}
        />
        <ItemMenuEntry
          icon={Palette}
          label={tx.style}
          action="style"
          onRun={() => deps.onDialog({ kind: 'style', panel: panel.id })}
        />
        <ItemMenuEntry
          icon={History}
          label={tx.history}
          action="history"
          onRun={() => deps.onDialog({ kind: 'history', id: panel.id })}
        />
        <ItemMenuEntry icon={PanelRight} label={tx.details} action="open" onRun={() => deps.onOpen(panel.id)} />
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ItemMenuEntry
          icon={Plus}
          label={tx.insertAfter}
          action="add-after"
          disabled={locked}
          onRun={() => deps.onAdd(panel.id)}
        />
        <ItemMenuEntry
          icon={ArrowUp}
          label={tx.up}
          action="move-forward"
          disabled={locked ?? (forward ? null : tx.first)}
          onRun={() => forward && void write([{ op: 'move_panel', id: panel.id, ...forward }], tx.upPanel)}
        />
        <ItemMenuEntry
          icon={ArrowDown}
          label={tx.down}
          action="move-backward"
          disabled={locked ?? (backward ? null : tx.last)}
          onRun={() => backward && void write([{ op: 'move_panel', id: panel.id, ...backward }], tx.downPanel)}
        />
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ItemMenuEntry
          icon={selected ? Square : SquareCheck}
          label={selected ? tx.unpick : tx.pick}
          action="select"
          onRun={() => deps.onSelect(panel.id, !selected)}
        />
        <ItemMenuEntry icon={Copy} label={tx.copyPanelId} action="copy-id" onRun={() => copyId(panel.id)} />
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ItemMenuEntry
          icon={Trash2}
          label={remove.armed ? remove.label(tx.confirmDelete) : tx.remove}
          action="remove"
          destructive
          disabled={locked}
          closeOnClick={remove.armed}
          onRun={() => {
            if (!remove.armed) return remove.arm()
            void write([{ op: 'remove_panel', id: panel.id, version: panel.version }], tx.removePanel).then(
              (response) => {
                if (response?.ok) deps.onRemoved(panel.id)
              },
            )
          }}
        />
      </ContextMenuGroup>
    </>
  )
}

function ShotMenu({ found, deps }: { found: FoundShot; deps: PanelMenuDeps }) {
  const tx = useCopy(panelMenuCopy)

  const { shot, panel, panelAt } = found
  const selected = deps.selected.has(shot.id)
  return (
    <>
      <ItemMenuTitle title={tx.shot(shot.number)} />
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ItemMenuEntry
          icon={Maximize2}
          label={tx.viewLarge}
          action="frame"
          disabled={shot.hasHtml ? null : tx.noKeyframe}
          onRun={() => deps.onDialog({ kind: 'frame', shot: shot.id })}
        />
        {deps.onRefer ? (
          <ItemMenuEntry
            icon={MessageSquarePlus}
            label={tx.refer}
            action="refer"
            onRun={() => deps.onRefer?.(shot.id)}
          />
        ) : null}
        <ItemMenuEntry
          icon={MessageSquareText}
          label={tx.addNote}
          action="comment"
          onRun={() => deps.onComment([shot.id])}
        />
        <ItemMenuEntry icon={PencilRuler} label={tx.redraw} action="design" onRun={() => deps.onDesign([shot.id])} />
        <ItemMenuEntry icon={Scissors} label={tx.watch} action="watch" onRun={() => deps.onWatch(shot.id)} />
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ItemMenuEntry
          icon={History}
          label={tx.history}
          action="history"
          onRun={() => deps.onDialog({ kind: 'history', id: shot.id })}
        />
        <ItemMenuEntry icon={PanelRight} label={tx.details} action="open" onRun={() => deps.onOpen(shot.id)} />
        <ItemMenuEntry
          icon={PanelRight}
          label={tx.openPanel(panelAt + 1)}
          action="open-panel"
          onRun={() => deps.onOpen(panel.id)}
        />
        <ItemMenuEntry
          icon={selected ? Square : SquareCheck}
          label={selected ? tx.unpick : tx.pick}
          action="select"
          onRun={() => deps.onSelect(shot.id, !selected)}
        />
        <ItemMenuEntry icon={Copy} label={tx.copyShotId} action="copy-id" onRun={() => copyId(shot.id, tx.shotWord)} />
      </ContextMenuGroup>
    </>
  )
}

function TargetItems({
  targets,
  onPick,
}: {
  targets: readonly { panel: PanelView; at: number }[]
  onPick: (id: string) => void
}) {
  return targets.map(({ panel, at }) => (
    <ContextMenuItem key={panel.id} onClick={() => onPick(panel.id)} data-item-menu-item="move-target">
      <ArrowDownToLine aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{titleAt(panel, at)}</span>
    </ContextMenuItem>
  ))
}

function GroupMenu({ deps }: { deps: PanelMenuDeps }) {
  const tx = useCopy(panelMenuCopy)

  const { panels, selected } = deps
  const picked = panels.filter((panel) => selected.has(panel.id))
  const pickedShots = allShots(panels).filter((item) => selected.has(item.shot.id))
  const ids = [...picked.map((panel) => panel.id), ...pickedShots.map((item) => item.shot.id)]
  const count = [
    picked.length ? tx.panelsCount(picked.length) : '',
    pickedShots.length ? tx.shotsCount(pickedShots.length) : '',
  ]
    .filter(Boolean)
    .join(listSeparator())
  const targets = moveTargets(panels, selected).map((panel) => ({ panel, at: panels.indexOf(panel) }))
  const [drills] = useState(() => drillsIntoSubmenu(document.documentElement.clientWidth))
  const [drilled, setDrilled] = useState(false)
  const moveBlocked = deps.readOnlyReason
    ? tx.readOnly(deps.readOnlyReason)
    : picked.length === 0
      ? tx.onlyShots
      : targets.length === 0
        ? tx.allPicked
        : null
  const move = (target: string) => void deps.write(moveAfterOps(panels, selected, target), tx.movePanels(picked.length))

  if (drilled)
    return (
      <>
        <ContextMenuGroup>
          <ContextMenuItem closeOnClick={false} onClick={() => setDrilled(false)} data-item-menu-item="back">
            <ChevronLeft aria-hidden="true" />
            {tx.back}
          </ContextMenuItem>
        </ContextMenuGroup>
        <ContextMenuSeparator />
        <ContextMenuGroup>
          <ContextMenuGroupLabel>{MOVE_AFTER()}</ContextMenuGroupLabel>
          <TargetItems targets={targets} onPick={move} />
        </ContextMenuGroup>
      </>
    )

  return (
    <>
      <ItemMenuTitle title={tx.pickedCount(count)} />
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ItemMenuEntry
          icon={MessageSquareText}
          label={tx.addNotes(count)}
          action="comment"
          onRun={() => deps.onComment(ids)}
        />
        <ItemMenuEntry
          icon={PencilRuler}
          label={tx.designCount(count)}
          action="design"
          onRun={() => deps.onDesign(ids)}
        />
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
        {moveBlocked ? (
          <ItemMenuEntry icon={ArrowDownToLine} label={MOVE_AFTER()} action="move-after" disabled={moveBlocked} />
        ) : drills ? (
          <ContextMenuItem closeOnClick={false} onClick={() => setDrilled(true)} data-item-menu-item="move-after">
            <ArrowDownToLine aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{MOVE_AFTER()}</span>
            <ChevronRight className="opacity-80" aria-hidden="true" />
          </ContextMenuItem>
        ) : (
          <ContextMenuSub>
            <ContextMenuSubTrigger data-item-menu-item="move-after">
              <ArrowDownToLine aria-hidden="true" />
              {MOVE_AFTER()}
            </ContextMenuSubTrigger>
            <ContextMenuSubPopup className="w-56" collisionPadding={MENU_EDGE} data-item-menu="move-targets">
              <TargetItems targets={targets} onPick={move} />
            </ContextMenuSubPopup>
          </ContextMenuSub>
        )}
        <ItemMenuEntry icon={X} label={tx.clear} action="clear" onRun={deps.onClear} />
      </ContextMenuGroup>
    </>
  )
}

export function PanelMenu({ menu, deps }: { menu: ReturnType<typeof useContextMenu>; deps: PanelMenuDeps }) {
  return (
    <ItemMenu menu={menu.menu} close={menu.close} focusBack={menu.focusBack} testId="panel">
      {(state) => {
        const id = state.value
        if (menuForGroup(deps.selected, id)) return <GroupMenu deps={deps} />
        const shot = findShot(deps.panels, id)
        if (shot) return <ShotMenu found={shot} deps={deps} />
        const panel = deps.panels.find((candidate) => candidate.id === id)
        return panel ? <SingleMenu panel={panel} deps={deps} /> : null
      }}
    </ItemMenu>
  )
}
