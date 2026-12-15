import { sourceKey } from '@dfs/contracts'
import { BoardBar } from '@dfs/ui/components/board-bar'
import type { BoardAction } from '@dfs/ui/components/board-tools'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { groupHandoff } from '@dfs/ui/lib/group-handoff'
import { useCitation } from '@dfs/ui/lib/host'
import { useCopy } from '@dfs/ui/lib/language'
import { BookOpen, Clapperboard, Repeat, Square, X } from 'lucide-react'
import { useCallback, useMemo, useSyncExternalStore } from 'react'
import type { FrameStore } from '@/editor/frame-store'
import { useProjectAssets } from '@/lib/api'
import { composeInHost, embedded } from '@/lib/host'
import type { MediaProject } from '../../../shared/api'
import { focusCopy } from '../copy/timeline/focus'
import { type FocusFacts, focusCard, focusFace, focusOf } from './focus'
import { canLoop } from './loop'
import { openSegmentInStoryboard } from './panel-ruler'
import { finestSegmentAt } from './panels'
import type { PathOf } from './references'
import type { TimelineItem } from './tracks'
import { contextOf } from './use-reference-context'
import type { TimelineDesk } from './use-timeline-desk'

const HANDOFF = 'timeline'

export interface DeskBarProps extends FocusFacts {
  desk: TimelineDesk
  store: FrameStore
  project: MediaProject
  composition: string | null
  item: TimelineItem | null
  pathOf: PathOf
  ready: boolean
  returnable: boolean
}

export function DeskBar({
  desk,
  store,
  project,
  composition,
  item,
  pathOf,
  ready,
  returnable,
  rows,
  tracks,
  spans,
  fps,
  total,
}: DeskBarProps) {
  const copy = useCopy(focusCopy)
  const assets = useProjectAssets()
  const range = useSyncExternalStore(desk.range.subscribe, desk.range.get)
  const tenth = Math.max(1, Math.round(fps / 10))
  const at = useSyncExternalStore(
    store.subscribe,
    useCallback(() => {
      const frame = store.get()
      return finestSegmentAt(rows, frame)?.from ?? frame - (frame % tenth)
    }, [store, rows, tenth]),
  )
  const facts = useMemo<FocusFacts>(() => ({ rows, tracks, spans, fps, total }), [rows, tracks, spans, fps, total])
  const { segmentKey } = desk
  const focus = useMemo(
    () => focusOf(rows, { range, item, segmentKey, frame: at }),
    [rows, range, item, segmentKey, at],
  )
  const face = focusFace(focus, facts)

  const refer = useCallback(() => {
    const now = focusOf(rows, { range: desk.range.get(), item, segmentKey, frame: store.get() })
    const clip =
      now.kind === 'clip' ? contextOf({ project, item: now.item, tracks, panels: spans, fps, pathOf }, assets) : null
    const { title, text, source } = focusCard(now, facts, {
      pathOf,
      roots: [project.repoDir, project.remotionDir],
      composition,
      clip,
    })
    composeInHost({
      title,
      text,
      handoff: groupHandoff(HANDOFF, [sourceKey(source)]),
      ...(returnable ? { source } : {}),
    }).catch((error: Error) => toastManager.add({ title: copy.referFailed, description: error.message, type: 'error' }))
  }, [
    rows,
    desk.range,
    item,
    segmentKey,
    store,
    project,
    tracks,
    spans,
    fps,
    pathOf,
    assets,
    facts,
    composition,
    returnable,
    copy,
  ])
  const citable = embedded && ready
  useCitation(citable ? refer : null)

  const { open } = face
  const looped = desk.rangeLooped
  const actions: BoardAction[] = [
    ...(range
      ? [
          {
            key: 'loop',
            label: looped ? copy.stopLoop : copy.loop,
            icon: looped ? <Square /> : <Repeat />,
            disabled: !canLoop(range),
            onClick: desk.loopSelection,
            testId: 'bar-loop',
          },
          { key: 'clear', label: copy.clear, icon: <X />, onClick: desk.clearRange, testId: 'bar-clear' },
        ]
      : []),
    ...(open && embedded
      ? [
          {
            key: 'open',
            label: open.layer === 'panel' ? copy.inStoryboard : copy.inShotList,
            icon: open.layer === 'panel' ? <BookOpen /> : <Clapperboard />,
            onClick: () => openSegmentInStoryboard(open),
            testId: 'bar-open',
          },
        ]
      : []),
  ]
  return (
    <BoardBar
      current={{
        code: face.code,
        title: face.title,
        range: face.range,
        onOpen: () => desk.show({ from: focus.from, to: focus.to }),
      }}
      actions={actions}
      onRefer={citable ? refer : null}
      compact
    />
  )
}
