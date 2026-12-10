import { ChevronUp, Minimize2, SquareStack, Wrench } from 'lucide-react'
import { type RefCallback, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ChatBubble } from '@/components/ui/chat/chat-bubble'
import { ChatConversation } from '@/components/ui/chat/chat-conversation'
import { ChatTypingIndicator } from '@/components/ui/chat/chat-typing-indicator'
import { useChatScroll } from '@/components/ui/chat/hooks/use-chat-scroll'
import { Spinner } from '@/components/ui/spinner'
import { MINI_PAGE, type MiniRow, shownMiniRows } from '@/lib/mini-chat'
import { cn } from '@/lib/utils'
import type { ThreadState } from '../../../../shared/api'
import { miniChatCopy } from '../../copy/components/chat/mini-chat'
import { useCopy } from '../../lib/language'
import { Markdown } from './markdown'
import { PendingQuestion, type RespondHandler } from './question-card'
import { PendingApproval } from './thread-timeline'

export const MINI_CHAT_GAP = 12
const INSET_CLEARANCE = 8
const LOAD_EARLIER_AT = 80

function useEarlierPages(total: number, viewport: { current: HTMLDivElement | null }) {
  const [limit, setLimit] = useState(MINI_PAGE)
  const anchor = useRef<number | null>(null)
  useLayoutEffect(() => {
    const element = viewport.current
    if (anchor.current === null || !element) return
    element.scrollTop = element.scrollHeight - anchor.current
    anchor.current = null
  })
  const more = () => {
    const element = viewport.current
    if (!element || limit >= total || element.scrollTop > LOAD_EARLIER_AT) return
    anchor.current = element.scrollHeight - element.scrollTop
    setLimit((current) => current + MINI_PAGE)
  }
  return { limit, more, reset: () => setLimit(MINI_PAGE) }
}

function MiniRowView({
  row,
  responding,
  onRespond,
}: {
  row: MiniRow
  responding: ReadonlySet<string>
  onRespond: RespondHandler
}) {
  const copy = useCopy(miniChatCopy)

  switch (row.kind) {
    case 'user':
      return (
        <div className="flex flex-col items-end gap-1">
          {row.cards.map((card) => (
            <span
              key={card.key}
              title={card.title}
              className="flex max-w-[85%] items-center gap-1.5 rounded-lg border bg-card px-2 py-1 text-muted-foreground"
            >
              <SquareStack aria-hidden className="size-3.5 shrink-0" />
              <span className="min-w-0 truncate">{card.title}</span>
            </span>
          ))}
          {row.text.trim() ? (
            <ChatBubble
              align="end"
              aria-label={row.steer ? copy.ownerSteer : copy.ownerMessage}
              className={cn(
                'max-w-[85%] whitespace-pre-wrap break-words px-3 py-1.5 leading-relaxed',
                row.steer && 'border border-foreground/20 border-dashed',
              )}
            >
              {row.text}
            </ChatBubble>
          ) : null}
        </div>
      )
    case 'reply':
      return (
        <article aria-label={copy.agent} className="min-w-0">
          <Markdown text={row.text} className="gap-1.5 [&>div]:gap-1.5" />
        </article>
      )
    case 'tools':
      return (
        <p className="flex items-center gap-1.5 text-muted-foreground" data-mini-tools>
          <Wrench aria-hidden className="size-3.5 shrink-0" />
          {copy.usedPrefix} {row.count} {copy.usedSuffix}
        </p>
      )
    case 'card':
      return (
        <p className="flex min-w-0 items-center gap-1.5 text-muted-foreground" title={row.title}>
          <SquareStack aria-hidden className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate">{row.title}</span>
        </p>
      )
    case 'note':
      return (
        <p className={cn('text-muted-foreground', row.tone === 'error' && 'text-destructive-foreground')}>{row.text}</p>
      )
    case 'approval':
      return row.entry.request.kind === 'question' ? (
        <PendingQuestion entry={row.entry} responding={responding.has(row.entry.approvalId)} onRespond={onRespond} />
      ) : (
        <PendingApproval entry={row.entry} responding={responding.has(row.entry.approvalId)} onRespond={onRespond} />
      )
  }
}

function StripLabel({ activity, lead }: { activity: ThreadState; lead: string | null }) {
  const copy = useCopy(miniChatCopy)

  if (activity === 'running')
    return (
      <>
        <Spinner className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 truncate">{copy.working}</span>
      </>
    )
  if (activity === 'waiting')
    return (
      <>
        <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-warning" />
        <span className="min-w-0 truncate font-medium">{copy.waiting}</span>
      </>
    )
  return <span className="min-w-0 truncate text-muted-foreground">{lead || copy.noReply}</span>
}

export function MiniChat({
  activity,
  lead,
  rows,
  running,
  open,
  onOpenChange,
  composerSlot,
  responding,
  onRespond,
  onFullView,
  onInset,
}: {
  activity: ThreadState
  lead: string | null
  rows: MiniRow[]
  running: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  composerSlot: RefCallback<HTMLDivElement>
  responding: ReadonlySet<string>
  onRespond: RespondHandler
  onFullView: (rows: MiniRow[], index: number) => void
  onInset: (height: number) => void
}) {
  const copy = useCopy(miniChatCopy)

  const root = useRef<HTMLDivElement>(null)
  const dock = useRef<HTMLDivElement>(null)
  const [mounted, setMounted] = useState(open)
  if (open && !mounted) setMounted(true)
  const scroll = useChatScroll({ active: open, itemCount: rows.length, layoutKey: rows.at(-1)?.key })
  const pages = useEarlierPages(rows.length, scroll.viewportRef)
  const shown = useMemo(() => shownMiniRows(rows, pages.limit), [rows, pages.limit])
  const reopen = useRef({ reset: pages.reset, resetScroll: scroll.resetScroll })
  reopen.current = { reset: pages.reset, resetScroll: scroll.resetScroll }

  useEffect(() => {
    if (!open) return
    reopen.current.reset()
    reopen.current.resetScroll(true)
  }, [open])

  useLayoutEffect(() => {
    const element = dock.current
    if (!element) return
    const report = () => onInset(element.offsetHeight + MINI_CHAT_GAP + INSET_CLEARANCE)
    report()
    const observer = new ResizeObserver(report)
    observer.observe(element)
    return () => {
      observer.disconnect()
      onInset(0)
    }
  }, [onInset])

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      const target = event.target as Element | null
      if (!target || root.current?.contains(target) || target.closest('[role=dialog],[data-slot=popover-popup]')) return
      onOpenChange(false)
    }
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      onOpenChange(false)
    }
    const blur = () => {
      if (document.activeElement instanceof HTMLIFrameElement) onOpenChange(false)
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', onEscape)
    window.addEventListener('blur', blur)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', onEscape)
      window.removeEventListener('blur', blur)
    }
  }, [open, onOpenChange])

  const fullView = useCallback(() => {
    const viewport = scroll.viewportRef.current
    const offset = rows.length - shown.length
    let index = shown.length - 1
    if (viewport) {
      const top = viewport.getBoundingClientRect().top
      const items = [...viewport.querySelectorAll<HTMLElement>('[data-mini-row]')]
      const seen = items.findIndex((item) => item.getBoundingClientRect().bottom > top + 4)
      if (seen !== -1) index = seen
    }
    onFullView(rows, offset + index)
  }, [rows, shown.length, onFullView, scroll.viewportRef])

  const waiting = activity === 'waiting'

  return (
    <div
      ref={root}
      data-mini-chat
      data-open={open}
      className="pointer-events-none flex size-full max-w-160 flex-col justify-end text-xs"
    >
      {mounted ? (
        <section
          aria-label={copy.recent}
          data-mini-list
          inert={!open}
          aria-hidden={open ? undefined : true}
          className={cn(
            'mb-2 flex max-h-[calc(50cqh-var(--spacing)*2)] min-h-0 origin-bottom flex-col overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg/8',
            'transition-[opacity,translate,clip-path,visibility] duration-180 ease-out motion-reduce:transition-none',
            open
              ? 'pointer-events-auto visible translate-y-0 opacity-100 [clip-path:inset(0_round_var(--radius-xl))]'
              : 'pointer-events-none invisible translate-y-2 opacity-0 [clip-path:inset(100%_0_0_0_round_var(--radius-xl))]',
          )}
        >
          <header className="flex h-9 shrink-0 items-center gap-2 border-b ps-3 pe-1.5">
            <h2 className="min-w-0 flex-1 truncate font-medium text-foreground">{copy.recent}</h2>
            <Button variant="ghost" size="xs" onClick={fullView} data-mini-full className="text-muted-foreground">
              <Minimize2 />
              {copy.openFull}
            </Button>
          </header>
          <ChatConversation
            scroll={{
              ...scroll,
              onScroll: (event) => {
                scroll.onScroll(event)
                pages.more()
              },
            }}
            label={copy.miniMessages}
            jumpLabel={copy.jumpLatest}
            live="off"
            className="flex-initial"
            contentClassName="flex flex-col gap-2.5 px-3 pt-3 pb-3"
          >
            {shown.length ? (
              shown.map((row) => (
                <div key={row.key} data-mini-row={row.key} className="min-w-0">
                  <MiniRowView row={row} responding={responding} onRespond={onRespond} />
                </div>
              ))
            ) : (
              <p className="text-muted-foreground">{copy.noMessages}</p>
            )}
            <ChatTypingIndicator visible={running && !waiting} label={copy.working} className="px-0 py-0.5" />
          </ChatConversation>
        </section>
      ) : null}
      <div ref={dock} className="pointer-events-auto flex flex-col" data-mini-dock>
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? copy.collapseRecent : copy.expandRecent}
          data-mini-bar
          data-activity={activity}
          onClick={() => onOpenChange(!open)}
          className={cn(
            'mx-3 flex h-7 min-w-0 cursor-pointer items-center gap-1.5 rounded-t-lg border border-b-0 bg-card px-3 text-start shadow-xs/5 outline-none',
            'transition-[translate,background-color] duration-120 ease-out hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0',
            waiting
              ? 'border-warning/32 bg-linear-to-r from-warning/12 to-warning/12 text-warning-foreground hover:from-warning/20 hover:to-warning/20 dark:from-warning/16 dark:to-warning/16 dark:hover:from-warning/24 dark:hover:to-warning/24'
              : 'text-foreground hover:bg-linear-to-r hover:from-foreground/6 hover:to-foreground/6',
          )}
        >
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <StripLabel activity={activity} lead={lead} />
          </span>
          <ChevronUp
            aria-hidden
            className={cn(
              'size-3.5 shrink-0 text-muted-foreground transition-transform duration-180 motion-reduce:transition-none',
              open && 'rotate-180',
            )}
          />
        </button>
        <div ref={composerSlot} className="flex flex-col rounded-xl bg-popover" data-mini-composer />
      </div>
    </div>
  )
}
