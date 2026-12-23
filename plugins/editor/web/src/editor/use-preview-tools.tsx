import { useCopy } from '@dfs/ui/lib/language'
import { ScanEye, SquareMousePointer, X } from 'lucide-react'
import { useCallback, useState } from 'react'
import { type FinderView, finderActions } from '@/timeline/desk-finder'
import { headerActionsCopy } from '../copy/editor/header-actions'
import { focusCopy } from '../copy/timeline/focus'
import type { HeaderAction } from './header-actions'
import { momentAction } from './moment-note'

export function usePreviewTools(ready: boolean, original: boolean, onOriginal?: () => void) {
  const copy = useCopy(headerActionsCopy)
  const words = useCopy(focusCopy)
  const [finder, setFinder] = useState<FinderView | null>(null)
  const [mode, setMode] = useState<'pick' | 'note' | null>(null)
  const picking = mode === 'pick'
  const noting = mode === 'note'
  const setPicking = useCallback(
    (next: boolean) => setMode((current) => (next ? 'pick' : current === 'pick' ? null : current)),
    [],
  )
  const setNoting = useCallback(
    (next: boolean) => setMode((current) => (next ? 'note' : current === 'note' ? null : current)),
    [],
  )
  const actions: HeaderAction[] = ready ? finderActions(words, setFinder) : []
  if (onOriginal)
    actions.push({
      kind: 'toggle',
      id: 'original',
      place: 'menu',
      rank: 6,
      icon: <ScanEye />,
      label: original ? copy.viewingSource : copy.viewSource,
      menuLabel: copy.viewSource,
      trail: original ? <X /> : null,
      hint: original ? copy.viewingSource : copy.viewSource,
      ariaLabel: copy.viewSource,
      testId: 'original-toggle',
      pressed: original,
      onPressedChange: onOriginal,
    })
  if (ready) {
    actions.push({
      kind: 'toggle',
      id: 'pick',
      rank: 1,
      icon: <SquareMousePointer />,
      label: copy.select,
      hint: picking ? copy.exitSelect : copy.select,
      ariaLabel: copy.select,
      testId: 'pick-toggle',
      pressed: picking,
      onPressedChange: setPicking,
    })
    actions.push(momentAction(noting, setNoting))
  }
  return { actions, finder, setFinder, picking, setPicking, noting, setNoting }
}
