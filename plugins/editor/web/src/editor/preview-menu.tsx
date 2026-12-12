import { copyOf } from '@dfs/contracts'
import { ContextMenuGroup, ContextMenuSeparator } from '@dfs/ui/components/ui/context-menu'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { copyText } from '@dfs/ui/lib/clipboard'
import type { Point } from '@dfs/ui/lib/context-menu'
import { useCopy } from '@dfs/ui/lib/language'
import { Clock, MessageSquareText, Pause, Play, SquareMousePointer } from 'lucide-react'
import { type ReactNode, type SyntheticEvent, useState } from 'react'
import { MenuRow, MenuTitle } from '@/components/menu-parts'
import { PageMenu, type PageMenuState, usePageMenu } from '@/components/page-menu'
import { previewMenuViewCopy } from '../copy/editor/preview-menu'
import {
  frameClock,
  frameTimeText,
  MOMENT_UNAVAILABLE,
  type PreviewMenuAction,
  previewMenuModel,
} from './preview-menu-model'

export const PREVIEW_MENU = 'preview'

export interface PreviewMenuProps {
  enabled?: boolean
  playing: boolean
  fps: number
  frame: () => number
  pickBlocker: string | null
  momentBlocker?: string | null
  onPick: (point: Point) => void
  onMoment?: () => void
  onToggle: (gesture: SyntheticEvent) => void
}

async function copyTime(text: string) {
  const copied = await copyText(text)
  toastManager.add(
    copied
      ? { title: copyOf(previewMenuViewCopy).copied, description: text, type: 'success' }
      : { title: copyOf(previewMenuViewCopy).copyFailed, description: text, type: 'error' },
  )
}

const ICONS: Record<PreviewMenuAction, (playing: boolean) => ReactNode> = {
  pick: () => <SquareMousePointer />,
  moment: () => <MessageSquareText />,
  toggle: (playing) => (playing ? <Pause /> : <Play />),
  'copy-time': () => <Clock />,
}

function PreviewMenuContent({ state, props }: { state: PageMenuState; props: PreviewMenuProps }) {
  const tx = useCopy(previewMenuViewCopy)

  const [frame] = useState(() => props.frame())
  const entries = previewMenuModel({
    playing: props.playing,
    pickBlocker: props.pickBlocker,
    momentBlocker: props.onMoment ? (props.momentBlocker ?? null) : MOMENT_UNAVAILABLE(),
    openedBy: state.openedBy,
  })
  const run = (action: PreviewMenuAction, event: SyntheticEvent) => {
    switch (action) {
      case 'pick':
        if (state.point) props.onPick(state.point)
        return
      case 'moment':
        props.onMoment?.()
        return
      case 'toggle':
        return props.onToggle(event)
      case 'copy-time':
        void copyTime(frameTimeText(frame, props.fps))
        return
    }
  }
  return (
    <>
      <MenuTitle>
        {tx.frame} {frameClock(frame, props.fps)}
      </MenuTitle>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        {entries.map((entry) => (
          <MenuRow
            key={entry.action}
            id={entry.action}
            icon={ICONS[entry.action](props.playing)}
            label={entry.label}
            disabled={entry.disabled}
            inlineReason={state.openedBy !== 'mouse'}
            onRun={(event) => run(entry.action, event)}
          />
        ))}
      </ContextMenuGroup>
    </>
  )
}

export function PreviewMenu(props: PreviewMenuProps) {
  const { menu, close } = usePageMenu(PREVIEW_MENU, { enabled: props.enabled })
  return (
    <PageMenu menu={menu} close={close} testId="preview-menu">
      {(state) => <PreviewMenuContent key={state.opened} state={state} props={props} />}
    </PageMenu>
  )
}
