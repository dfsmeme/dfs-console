import { BoardBar } from '@dfs/ui/components/board-bar'
import type { BoardAction } from '@dfs/ui/components/board-tools'
import { BookmarkButton } from '@dfs/ui/components/bookmark-button'
import { useCopy } from '@dfs/ui/lib/language'
import { Headphones, Layers, MessageSquareText, Mountain, Pencil, PencilRuler } from 'lucide-react'
import type { PanelView, ShotRange } from '../../../shared/api'
import { browseCopy } from '../copy/board/browse'
import { pickedBarCopy } from '../copy/board/picked-bar'
import { shotRangesCopy } from '../copy/board/shot-ranges'
import { type PanelTime, panelCode, timeRange } from './groups'
import { panelSource } from './refer'
import { shotLinks } from './shot-links'
import { openShots } from './shot-ranges'
import { NO_TAKES } from './takes'

export function PickedBar({
  current,
  time,
  picked,
  panels,
  shots,
  linksOpen,
  onLinks,
  onEdit,
  onMedia,
  onRefer,
  only,
  onOnly,
  onComment,
  onTakes,
  onDesign,
  onClimb,
  onClear,
}: {
  current: PanelView
  time: PanelTime
  picked: readonly PanelView[]
  panels: readonly PanelView[]
  shots: readonly ShotRange[] | null
  linksOpen: boolean
  onLinks: (open: boolean) => void
  onEdit: () => void
  onMedia: () => void
  onRefer: (() => void) | null
  only: boolean
  onOnly: () => void
  onComment: () => void
  onTakes: (() => void) | null
  onDesign: () => void
  onClimb: () => void
  onClear: () => void
}) {
  const labels = useCopy(browseCopy)
  const copy = useCopy(pickedBarCopy)
  const links = useCopy(shotRangesCopy)
  const count = picked.length
  const code = panelCode(time.at)
  const items =
    shots && linksOpen ? shotLinks(shots, panels, new Set((count ? picked : [current]).map(({ id }) => id))) : []
  const menu: BoardAction[] = [
    { key: 'comment', label: copy.addNote, icon: <MessageSquareText />, onClick: onComment, testId: 'picked-comment' },
    {
      key: 'takes',
      label: copy.listen,
      icon: <Headphones />,
      disabled: !onTakes,
      note: onTakes ? undefined : NO_TAKES(),
      onClick: () => onTakes?.(),
      testId: 'picked-takes',
    },
    { key: 'design', label: copy.design, icon: <PencilRuler />, onClick: onDesign, testId: 'picked-design' },
    { key: 'climb', label: copy.climb, icon: <Mountain />, onClick: onClimb, testId: 'picked-climb' },
  ]
  const actions: BoardAction[] =
    count <= 1
      ? [
          { key: 'edit', label: labels.edit, icon: <Pencil />, onClick: onEdit, testId: 'panel-edit' },
          {
            key: 'media',
            label: `${labels.materials} ${current.materials.length}`,
            icon: <Layers />,
            onClick: onMedia,
            testId: 'panel-media',
          },
        ]
      : []
  return (
    <BoardBar
      current={{
        code,
        title: current.name,
        range: timeRange(time.start, time.end, time.estimated || time.approximate),
        onOpen: onEdit,
      }}
      picked={count ? { label: labels.selected(count), only, canOnly: true, onOnly, onClear } : null}
      mark={<BookmarkButton source={panelSource(current.id)} />}
      actions={actions}
      links={{
        label: labels.shots,
        open: linksOpen,
        onOpen: onLinks,
        tray: {
          title: links.linkedTo(count > 1 ? labels.selected(count) : code),
          count: links.count(items.length),
          items,
          empty: shots ? links.none : labels.noShots,
          openLabel: (item) => links.locate(item.code),
          onOpen: (id) => openShots([id], 'locate'),
          pickAll: {
            label: links.pickAll,
            onClick: () =>
              openShots(
                items.map((item) => item.id),
                'pick',
              ),
          },
        },
      }}
      menu={menu}
      onRefer={onRefer}
    />
  )
}
