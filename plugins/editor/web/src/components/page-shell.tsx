import { Button } from '@dfs/ui/components/ui/button'
import { Card, CardHeader, CardPanel, CardTitle } from '@dfs/ui/components/ui/card'
import { cn } from '@dfs/ui/lib/utils'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useEngineChoice } from '@/engines/choose-engine'
import { embedded, useWindowBarStyle } from '@/lib/host'
import { ThemeToggle } from './theme-toggle'

export function ViewBar({ icon: Icon, view, children }: { icon: LucideIcon; view: string; children?: ReactNode }) {
  const barStyle = useWindowBarStyle()
  return (
    <header
      className="flex h-12 shrink-0 items-center gap-2 border-b bg-background px-4"
      style={barStyle}
      data-testid="view-bar"
    >
      {barStyle ? null : <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
      <h1 className={barStyle ? 'sr-only' : 'shrink-0 font-heading font-medium text-sm'}>{view}</h1>
      {children}
      {embedded ? null : (
        <div className="ml-auto">
          <ThemeToggle />
        </div>
      )}
    </header>
  )
}

export function PageShell({
  icon,
  view,
  project,
  children,
}: {
  icon: LucideIcon
  view: string
  project?: { name: string; repoDir: string } | null
  children: ReactNode
}) {
  const choice = useEngineChoice()
  return (
    <div className="flex h-view flex-col">
      <ViewBar icon={icon} view={view}>
        {project && !embedded ? (
          <span className="min-w-0 truncate text-muted-foreground text-sm" title={project.repoDir}>
            {project.name}
          </span>
        ) : null}
        {choice.action?.kind === 'button' ? (
          <Button variant="outline" size="sm" onClick={choice.action.onClick} data-testid={choice.action.testId}>
            {choice.action.icon}
            {choice.action.menuLabel}
          </Button>
        ) : null}
        {choice.dialog}
      </ViewBar>
      <main className="flex min-h-0 flex-1 flex-col overflow-auto bg-background">{children}</main>
    </div>
  )
}

export function Panel({ title, className, children }: { title: ReactNode; className?: string; children?: ReactNode }) {
  return (
    <Card className={cn('min-w-0', className)}>
      <CardHeader className={cn('p-3', children && 'pb-0')}>
        <CardTitle className="text-sm leading-5">{title}</CardTitle>
      </CardHeader>
      {children ? <CardPanel className="flex flex-col gap-3 p-3">{children}</CardPanel> : null}
    </Card>
  )
}

export function Notice({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex w-full max-w-2xl flex-col p-4">
      <Panel title={title}>{children}</Panel>
    </div>
  )
}

export function Detail({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <pre
      className={cn(
        'max-h-[50vh] overflow-auto rounded-lg border bg-muted/50 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words',
        className,
      )}
    >
      {children}
    </pre>
  )
}
