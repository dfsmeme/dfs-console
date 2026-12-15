import { BoardBar } from '@dfs/ui/components/board-bar'
import type { BoardAction } from '@dfs/ui/components/board-tools'
import { BookmarkButton } from '@dfs/ui/components/bookmark-button'
import { useCopy } from '@dfs/ui/lib/language'
import { Clapperboard, MessageSquareText, Pencil, PencilRuler } from 'lucide-react'
import type { ScriptLineView, ShotListState, ShotView } from '../../../shared/api'
import type { TimedShot } from '../../../shared/timeline'
import { browseCopy } from '../copy/board/browse'
import { shotMenuCopy } from '../copy/board/shot-menu'
import { shotSource } from './format'
import { openInEditor, openPanel } from './open'
import { panelLinks, panelOverlaps } from './panel-links'
import { rangeText, shotCode, shotName } from './shot-names'

export function ShotBar({
  state,
  lines,
  current,
  picked,
  pickedMotions,
  only,
  onOnly,
  onClear,
  linksOpen,
  onLinks,
  onEdit,
  onComment,
  onDesign,
  onRefer,
}: {
  state: ShotListState
  lines: ReadonlyMap<string, ScriptLineView>
  current: TimedShot<ShotView>
  picked: readonly TimedShot<ShotView>[]
  pickedMotions: number
  only: boolean
  onOnly: (() => void) | null
  onClear: () => void
  linksOpen: boolean
  onLinks: (open: boolean) => void
  onEdit: () => void
  onComment: () => void
  onDesign: (() => void) | null
  onRefer: (() => void) | null
}) {
  const copy = useCopy(browseCopy)
  const menuCopy = useCopy(shotMenuCopy)
  const count = picked.length + pickedMotions
  const one = count === 0 || (picked.length === 1 && !pickedMotions)
  const subject = picked[0] ?? current
  const pickedLabel = pickedMotions ? copy.selectedItems(count) : copy.selected(count)
  const items = linksOpen ? panelLinks(panelOverlaps(state, lines, picked.length ? picked : [current])) : []
  const menu: BoardAction[] = [
    {
      key: 'comment',
      label: menuCopy.addNote,
      icon: <MessageSquareText />,
      onClick: onComment,
      testId: 'picked-comment',
    },
    ...(onDesign
      ? [
          {
            key: 'design',
            label: menuCopy.redraw,
            icon: <PencilRuler />,
            onClick: onDesign,
            testId: 'picked-design',
          },
        ]
      : []),
    ...(one
      ? [
          {
            key: 'watch',
            label: menuCopy.watch,
            icon: <Clapperboard />,
            onClick: () => openInEditor(subject.shot.id),
            testId: 'picked-watch',
          },
        ]
      : []),
  ]
  return (
    <BoardBar
      current={{
        code: shotCode(current.at),
        title: shotName(state, current.shot),
        range: rangeText(current),
        onOpen: onEdit,
      }}
      picked={count ? { label: pickedLabel, only, canOnly: onOnly !== null, onOnly: () => onOnly?.(), onClear } : null}
      mark={<BookmarkButton source={shotSource(current.shot.id)} />}
      actions={one ? [{ key: 'edit', label: copy.edit, icon: <Pencil />, onClick: onEdit, testId: 'shot-edit' }] : []}
      links={{
        label: copy.panels,
        open: linksOpen,
        onOpen: onLinks,
        tray: {
          title: copy.linkedTo(picked.length > 1 ? copy.selected(picked.length) : shotCode(subject.at)),
          count: copy.count(items.length),
          items,
          empty: copy.noPanel,
          openLabel: (item) => copy.locate(item.code),
          onOpen: (id) => openPanel(id, true),
        },
      }}
      menu={menu}
      onRefer={onRefer}
    />
  )
}
