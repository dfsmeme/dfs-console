import { BoardFinder, type FinderView } from '@dfs/ui/components/board-tools'
import { useCopy } from '@dfs/ui/lib/language'
import { List, Search } from 'lucide-react'
import { useMemo } from 'react'
import type { HeaderAction } from '@/editor/header-actions'
import { focusCopy } from '../copy/timeline/focus'
import { type DirectoryTarget, directoryOf } from './directory'
import type { FocusFacts } from './focus'

export type { FinderView }

export function finderActions(copy: typeof focusCopy.zh, onOpen: (view: FinderView) => void): HeaderAction[] {
  return [
    {
      kind: 'button',
      id: 'directory',
      rank: 4,
      icon: <List />,
      label: copy.directory,
      hint: copy.directory,
      ariaLabel: copy.directory,
      testId: 'directory-open',
      onClick: () => onOpen('directory'),
    },
    {
      kind: 'button',
      id: 'find',
      rank: 3,
      icon: <Search />,
      label: copy.find,
      hint: copy.find,
      ariaLabel: copy.find,
      testId: 'find',
      onClick: () => onOpen('find'),
    },
  ]
}

export function DeskFinder({
  view,
  onClose,
  onGo,
  rows,
  tracks,
  spans,
  fps,
  total,
}: FocusFacts & { view: FinderView | null; onClose: () => void; onGo: (target: DirectoryTarget) => void }) {
  const copy = useCopy(focusCopy)
  const shown = view !== null
  const directory = useMemo(
    () => (shown ? directoryOf(rows, spans, tracks, fps, total) : null),
    [shown, rows, spans, tracks, fps, total],
  )
  const open = (id: string) => {
    const target = directory?.targets.get(id)
    if (target) onGo(target)
  }
  return (
    <BoardFinder
      view={view}
      onClose={onClose}
      directory={{ title: copy.directory, items: directory?.items ?? [], onOpen: open }}
      find={{
        placeholder: copy.findPlaceholder,
        empty: copy.findEmpty,
        search: directory?.search ?? (() => []),
        onOpen: open,
      }}
    />
  )
}
