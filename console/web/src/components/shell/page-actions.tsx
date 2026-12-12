import type { PageAction, PageActionDot } from '@dfs/contracts'
import { parens } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { cn } from '@dfs/ui/lib/utils'
import {
  Download,
  FolderInput,
  FolderOpen,
  FolderPlus,
  FolderUp,
  type LucideIcon,
  Plus,
  RefreshCw,
  Upload,
} from 'lucide-react'
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from 'react'
import { pluginIcon } from '@/components/plugin-icon'
import { pageActionsCopy } from '../../copy/components/shell/page-actions'
import { useCopy } from '../../lib/language'

export interface PageActionItem {
  id: string
  label: string
  icon: ReactNode
  primary?: boolean
  busy?: boolean
  dot?: PageActionDot | null
  note?: string | null
  onClick: () => void
}

const ACTION_ICONS: Record<string, LucideIcon> = {
  download: Download,
  'folder-input': FolderInput,
  'folder-open': FolderOpen,
  'folder-plus': FolderPlus,
  'folder-up': FolderUp,
  plus: Plus,
  'refresh-cw': RefreshCw,
  upload: Upload,
}

const DOT_TONE: Record<PageActionDot, string> = {
  info: 'bg-info',
  success: 'bg-success',
  warning: 'bg-warning',
  error: 'bg-destructive',
}

export function pageActionItems(actions: readonly PageAction[], onClick: (id: string) => void): PageActionItem[] {
  return actions.map((action) => {
    const Icon = ACTION_ICONS[action.icon] ?? pluginIcon(action.icon)
    return { ...action, icon: <Icon />, onClick: () => onClick(action.id) }
  })
}

function ActionButton({ action, compact }: { action: PageActionItem; compact: boolean }) {
  const copy = useCopy(pageActionsCopy)

  const name = action.note ? copy.withNote(action.label, action.note) : action.label
  return (
    <Button
      variant={action.primary ? 'default' : 'outline'}
      size={compact ? 'icon-sm' : 'sm'}
      onClick={action.onClick}
      aria-label={compact ? name : undefined}
      title={compact ? action.label : undefined}
      data-page-action={action.id}
      data-page-action-busy={action.busy || undefined}
    >
      {action.busy ? <Spinner /> : action.icon}
      {compact ? null : action.label}
      {action.note && !compact ? <span className="sr-only">{parens(action.note)}</span> : null}
      {action.dot ? (
        <span
          aria-hidden="true"
          data-page-action-dot={action.dot}
          className={cn('absolute -end-1 -top-1 size-2.5 rounded-full ring-2 ring-background', DOT_TONE[action.dot])}
        />
      ) : null}
    </Button>
  )
}

function ActionRow({ actions, compact }: { actions: readonly PageActionItem[]; compact: boolean }) {
  return actions.map((action) => <ActionButton key={action.id} action={action} compact={compact} />)
}

function px(value: string) {
  return Number.parseFloat(value) || 0
}

function useCompact(
  title: RefObject<HTMLElement | null> | undefined,
  slot: RefObject<HTMLElement | null>,
  measure: RefObject<HTMLElement | null>,
  enabled: boolean,
) {
  const [compact, setCompact] = useState(false)
  useLayoutEffect(() => {
    const barEl = slot.current?.parentElement
    if (!enabled || !barEl) {
      setCompact(false)
      return
    }
    const update = () => {
      const titleEl = title?.current
      const slotEl = slot.current
      const measureEl = measure.current
      if (!titleEl || !slotEl || !measureEl) return
      const barStyle = getComputedStyle(barEl)
      const gap = px(barStyle.columnGap)
      const box = titleEl.parentElement
      let used = px(barStyle.paddingLeft) + px(barStyle.paddingRight)
      const items = [...barEl.children].filter((child) => getComputedStyle(child).position !== 'absolute')
      for (const child of items) {
        if (child === slotEl) continue
        if (child === box) {
          const boxStyle = getComputedStyle(child)
          used += px(boxStyle.paddingLeft) + px(boxStyle.paddingRight)
          const inner = [...child.children]
          for (const part of inner) used += part === titleEl ? titleEl.scrollWidth : (part as HTMLElement).offsetWidth
          used += px(boxStyle.columnGap) * Math.max(0, inner.length - 1)
        } else used += (child as HTMLElement).offsetWidth
      }
      used += gap * Math.max(0, items.length - 1)
      setCompact(used + measureEl.offsetWidth > barEl.clientWidth)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(barEl)
    if (measure.current) observer.observe(measure.current)
    if (title?.current) observer.observe(title.current)
    return () => observer.disconnect()
  }, [title, slot, measure, enabled])
  return compact
}

export function PageActions({
  actions,
  title,
  fit = false,
}: {
  actions: readonly PageActionItem[]
  title?: RefObject<HTMLElement | null>
  fit?: boolean
}) {
  const slot = useRef<HTMLDivElement>(null)
  const measure = useRef<HTMLDivElement>(null)
  const compact = useCompact(title, slot, measure, fit && actions.length > 0)
  if (!actions.length) return null
  return (
    <>
      <div ref={slot} className="flex shrink-0 items-center gap-1.5" data-page-actions={compact ? 'compact' : 'full'}>
        <ActionRow actions={actions} compact={compact} />
      </div>
      {fit ? (
        <div
          ref={measure}
          aria-hidden="true"
          inert
          className="pointer-events-none invisible absolute top-0 left-0 flex w-max items-center gap-1.5"
        >
          <ActionRow actions={actions} compact={false} />
        </div>
      ) : null}
    </>
  )
}
