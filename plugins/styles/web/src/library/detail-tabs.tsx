import { TabsList, TabsTab } from '@dfs/ui/components/ui/tabs'
import type { ReactNode } from 'react'

export function DetailTabList({ children, ...props }: { 'aria-label': string; children: ReactNode }) {
  return (
    <TabsList
      {...props}
      variant="underline"
      className="-mx-1.5 w-auto flex-wrap justify-start gap-y-2 max-sm:gap-x-px sm:-mx-2 *:data-[slot=tab-indicator]:hidden"
    >
      {children}
    </TabsList>
  )
}

export function DetailTab({
  value,
  name,
  count,
  showZero,
}: {
  value: string
  name: string
  count?: number
  showZero?: boolean
}) {
  return (
    <TabsTab
      value={value}
      className="grow-0 max-sm:px-1 data-active:after:absolute data-active:after:inset-x-0 data-active:after:-bottom-1.5 data-active:after:h-0.5 data-active:after:bg-primary"
      data-tab={value}
    >
      {name}
      {count || showZero ? <span className="text-muted-foreground text-xs tabular-nums">{count}</span> : null}
    </TabsTab>
  )
}
