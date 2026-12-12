import { Button } from '@dfs/ui/components/ui/button'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@dfs/ui/components/ui/tabs'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { X } from 'lucide-react'
import { type ReactNode, useCallback, useState } from 'react'
import { Hint } from '@/components/hint'
import { ICON_XS_GHOST_AT_END } from '@/lib/ghost-edge'
import { sidePanelCopy } from '../copy/editor/side-panel'
import type { SidePanelMode } from './layout'

export type SideView = 'selection' | 'pick'

export interface SideTab {
  id: SideView
  label: string
  icon?: ReactNode
  content: ReactNode
}

export interface SideViewState {
  side: SideView | null
  show: (view: SideView) => void
  close: () => void
}

export function useSideView(): SideViewState {
  const [side, setSide] = useState<SideView | null>(null)
  const close = useCallback(() => setSide(null), [])
  return { side, show: setSide, close }
}

export function SidePanel({
  tabs,
  active,
  mode = 'side',
  width,
  onActive,
  onClose,
}: {
  tabs: readonly SideTab[]
  active: SideView | null
  mode?: SidePanelMode
  width?: number
  onActive: (view: SideView) => void
  onClose: () => void
}) {
  const copy = useCopy(sidePanelCopy)

  const current = tabs.find((tab) => tab.id === active)
  if (!current) return null
  return (
    <aside
      className={cn(
        'flex min-h-0 flex-col bg-background',
        (mode === 'side' || mode === 'below') && 'shrink-0 border-l',
        mode === 'sheet' && 'relative z-40 flex-1 border-t shadow-[0_-12px_24px_-12px_--theme(--color-black/24%)]',
      )}
      style={mode === 'sheet' ? undefined : { width: width ?? 340 }}
      aria-label={current.label}
      data-testid="side-panel"
      data-layout={mode}
    >
      <Tabs value={current.id} onValueChange={(value) => onActive(value as SideView)} className="min-h-0 flex-1 gap-0">
        <div className="flex h-10 shrink-0 items-center gap-2 border-b pr-4 pl-2">
          <TabsList variant="underline" aria-label={copy.panel} className="h-full gap-x-1 self-stretch py-0">
            {tabs.map((tab) => (
              <TabsTab
                key={tab.id}
                value={tab.id}
                size="sm"
                className="grow-0 text-xs"
                data-testid={`side-tab-${tab.id}`}
              >
                {tab.icon}
                {tab.label}
              </TabsTab>
            ))}
          </TabsList>
          <Hint label={copy.collapse}>
            <Button
              variant="ghost"
              size="icon-xs"
              className={cn('ml-auto', ICON_XS_GHOST_AT_END)}
              aria-label={copy.collapse}
              onClick={onClose}
              data-testid="side-close"
            >
              <X />
            </Button>
          </Hint>
        </div>
        <TabsPanel value={current.id} className="flex min-h-0 flex-1 flex-col" data-testid={`side-${current.id}`}>
          {current.content}
        </TabsPanel>
      </Tabs>
    </aside>
  )
}
