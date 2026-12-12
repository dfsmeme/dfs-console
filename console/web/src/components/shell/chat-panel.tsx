import { bothOf, type LocalizedText, localized } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { Tabs, TabsList, TabsTab } from '@dfs/ui/components/ui/tabs'
import { cn } from '@dfs/ui/lib/utils'
import { PanelRightOpen } from 'lucide-react'
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react'
import { TabName } from '@/components/work-panel/tab-name'
import { PANEL_KEY_STEP } from '@/lib/layout-prefs'
import type { ThreadState } from '../../../../shared/api'
import { chatPanelCopy } from '../../copy/components/shell/chat-panel'
import { useCopy } from '../../lib/language'
import { useShell } from './shell-context'

export type ChatActivity = ThreadState

export const ACTIVITY_LABELS: Record<ChatActivity, LocalizedText> = {
  idle: '',
  running: bothOf(chatPanelCopy, 'running'),
  waiting: bothOf(chatPanelCopy, 'waiting'),
}

export function ActivityBadge({ activity }: { activity: ChatActivity }) {
  if (activity !== 'waiting') return null
  return (
    <span
      data-testid="chat-activity"
      aria-hidden="true"
      className="-top-1 -right-1 absolute size-2.5 rounded-full border-2 border-background bg-warning"
    />
  )
}

const MOBILE_TAB = 'h-7 px-3 text-sm sm:h-7'

export function ChatToggle({ activity, contentLabel }: { activity: ChatActivity; contentLabel: string }) {
  const copy = useCopy(chatPanelCopy)

  const { chatShown, showChat } = useShell()
  return (
    <Tabs value={chatShown ? 'chat' : 'content'} onValueChange={(value) => showChat(value === 'chat')}>
      <TabsList
        size="sm"
        aria-label={copy.toggle(contentLabel)}
        className="shrink-0"
        data-chat-toggle
        data-activity={activity}
      >
        <TabsTab value="chat" aria-label={copy.threadTab(localized(ACTIVITY_LABELS[activity]))} className={MOBILE_TAB}>
          {activity === 'running' ? (
            <Spinner className="size-3.5" data-testid="chat-activity" aria-hidden="true" />
          ) : null}
          {copy.thread}
          <ActivityBadge activity={activity} />
        </TabsTab>
        <TabsTab value="content" className={cn(MOBILE_TAB, 'max-w-32')} data-panel-toggle>
          <TabName label={contentLabel} />
        </TabsTab>
      </TabsList>
    </Tabs>
  )
}

export function PanelOpenButton() {
  const copy = useCopy(chatPanelCopy)

  const { wide, panelMode, showPanel } = useShell()
  if (!wide || panelMode !== 'collapsed') return null
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={copy.openPanel}
      title={copy.openPanel}
      data-panel-open
      className="text-muted-foreground"
      onClick={showPanel}
    >
      <PanelRightOpen />
    </Button>
  )
}

function useNoTextSelection(active: boolean) {
  useEffect(() => {
    if (!active) return
    const root = document.documentElement
    const previous = root.style.userSelect
    root.style.userSelect = 'none'
    window.getSelection()?.removeAllRanges()
    return () => {
      root.style.userSelect = previous
    }
  }, [active])
}

export function WorkspaceSplitter({
  width,
  onResize,
  onResizeEnd,
}: {
  width: number
  onResize: (width: number) => void
  onResizeEnd: (width: number) => void
}) {
  const copy = useCopy(chatPanelCopy)

  const start = useRef<{ x: number; width: number } | null>(null)
  const latest = useRef(width)
  const [dragging, setDragging] = useState(false)
  latest.current = width
  useNoTextSelection(dragging)

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    window.getSelection()?.removeAllRanges()
    event.currentTarget.setPointerCapture(event.pointerId)
    start.current = { x: event.clientX, width }
    setDragging(true)
  }
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    if (!start.current) return
    onResize(start.current.width - (event.clientX - start.current.x))
  }
  const finish = () => {
    if (!start.current) return
    start.current = null
    setDragging(false)
    onResizeEnd(latest.current)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const delta = event.key === 'ArrowLeft' ? PANEL_KEY_STEP : event.key === 'ArrowRight' ? -PANEL_KEY_STEP : 0
    if (!delta) return
    event.preventDefault()
    onResizeEnd(width + delta)
  }

  return (
    <>
      <button
        type="button"
        aria-label={copy.resize}
        data-dragging={dragging}
        data-workspace-splitter
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        onKeyDown={onKeyDown}
        className="-start-[3px] absolute inset-y-0 z-20 w-[5px] cursor-col-resize touch-none outline-none transition-colors hover:bg-ring/60 focus-visible:bg-ring data-[dragging=true]:bg-ring"
      />
      {dragging ? <div aria-hidden="true" className="fixed inset-0 z-30 cursor-col-resize select-none" /> : null}
    </>
  )
}
