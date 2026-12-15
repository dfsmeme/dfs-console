import { type BoardAction, BoardTools, BoardTitle as SharedTitle } from '@dfs/ui/components/board-tools'
import { useCopy } from '@dfs/ui/lib/language'
import { AlignLeft, LayoutList, Table2 } from 'lucide-react'
import { browseCopy } from '../copy/board/browse'
import { headerCopy } from '../copy/board/header'
import { voiceOf } from './format'
import { matches, panelCode, type Timeline, timeCode } from './groups'

export function BoardTitle() {
  const copy = useCopy(headerCopy)
  return <SharedTitle icon={<LayoutList />} name={copy.storyboard} />
}

export function StoryTools({
  timeline,
  counts,
  read,
  onRead,
  onLocate,
  onGroup,
  actions,
}: {
  timeline: Timeline
  counts: string
  read: boolean
  onRead: (value: boolean) => void
  onLocate: (id: string) => void
  onGroup: (number: number) => void
  actions: readonly BoardAction[]
}) {
  const copy = useCopy(browseCopy)
  const search = (query: string) =>
    timeline.groups
      .flatMap((group) => group.panels)
      .flatMap((panel) => {
        const time = timeline.times.get(panel.id)
        if (!time || !matches(panel, time, query)) return []
        return [
          {
            id: panel.id,
            code: panelCode(time.at),
            text: panel.name || voiceOf(panel) || panel.visual,
            time: time.seconds === null ? undefined : timeCode(time.start, time.approximate),
          },
        ]
      })
  return (
    <BoardTools
      directory={{
        label: copy.directory,
        title: [copy.directory, counts].filter(Boolean).join(' · '),
        items: timeline.groups.map((group) => ({
          id: String(group.number),
          code: String(group.number).padStart(2, '0'),
          text: group.title,
          time: group.range,
        })),
        onOpen: (id) => onGroup(Number(id)),
      }}
      counts={counts}
      find={{ placeholder: copy.query, empty: copy.empty, search, onOpen: onLocate }}
      modes={[
        { value: 'table', label: copy.table, icon: Table2, testId: 'table' },
        { value: 'read', label: copy.read, icon: AlignLeft, testId: 'read' },
      ]}
      mode={read ? 'read' : 'table'}
      onMode={(mode) => onRead(mode === 'read')}
      actions={actions}
    />
  )
}
