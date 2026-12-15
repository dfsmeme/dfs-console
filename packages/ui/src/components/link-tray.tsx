import { ArrowUpRight, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { boardBarCopy } from '../copy/components/board-bar'
import { useCopy } from '../lib/language'
import { Button } from './ui/button'

export interface LinkItem {
  id: string
  code: string
  title: string
  range: string
  seconds: number | null
  mark?: string
  text?: string
  thumb?: ReactNode
}

export interface LinkTrayProps {
  title: string
  count: string
  items: readonly LinkItem[]
  empty: string
  openLabel: (item: LinkItem) => string
  onOpen: (id: string) => void
  pickAll?: { label: string; onClick: () => void } | null
  onClose: () => void
  testId: string
}

function useEnds(signature: string) {
  const ref = useRef<HTMLUListElement>(null)
  const [ends, setEnds] = useState({ start: true, end: true })
  useLayoutEffect(() => {
    const node = ref.current
    if (!node || !signature) return
    const measure = () => {
      const start = node.scrollLeft <= 1
      const end = node.scrollLeft + node.clientWidth >= node.scrollWidth - 1
      setEnds((now) => (now.start === start && now.end === end ? now : { start, end }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    node.addEventListener('scroll', measure, { passive: true })
    return () => {
      observer.disconnect()
      node.removeEventListener('scroll', measure)
    }
  }, [signature])
  return { ref, ends }
}

export function LinkTray({ title, count, items, empty, openLabel, onOpen, pickAll, onClose, testId }: LinkTrayProps) {
  const copy = useCopy(boardBarCopy)
  const { ref, ends } = useEnds(items.map((item) => item.id).join() || 'empty')
  const turn = (step: 1 | -1) => {
    const node = ref.current
    if (node) node.scrollBy({ left: step * node.clientWidth * 0.9, behavior: 'smooth' })
  }
  return (
    <section className="border-border/40 border-b px-2 pb-2 @min-[700px]:px-4" aria-label={title} data-testid={testId}>
      <div className="flex h-10 items-center gap-1 ps-1">
        <h2 className="min-w-0 truncate font-semibold text-sm">{title}</h2>
        <span className="shrink-0 text-muted-foreground text-xs tabular-nums">{count}</span>
        <span className="flex-1" />
        {pickAll && items.length ? (
          <Button variant="ghost" size="xs" onClick={pickAll.onClick} data-testid="links-pick-all">
            {pickAll.label}
          </Button>
        ) : null}
        {ends.start && ends.end ? null : (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={copy.prev}
              title={copy.prev}
              disabled={ends.start}
              onClick={() => turn(-1)}
              data-testid="links-prev"
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={copy.next}
              title={copy.next}
              disabled={ends.end}
              onClick={() => turn(1)}
              data-testid="links-next"
            >
              <ChevronRight />
            </Button>
          </>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={copy.fold}
          title={copy.fold}
          onClick={onClose}
          data-testid="links-close"
        >
          <X />
        </Button>
      </div>
      {items.length ? (
        <ul ref={ref} className="flex [scrollbar-width:none] snap-x gap-2 overflow-x-auto p-1" data-testid="links">
          {items.map((item) => (
            <li key={item.id} className="min-w-0 max-w-[420px] flex-[1_0_min(260px,86%)] snap-start">
              <button
                type="button"
                className="group/link flex h-full w-full cursor-pointer items-center gap-3 rounded-lg bg-muted/72 p-2 text-start outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={openLabel(item)}
                onClick={() => onOpen(item.id)}
                data-testid="link-item"
                data-link={item.id}
              >
                {item.thumb}
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex min-w-0 items-center gap-2 text-sm">
                    <span className="shrink-0 font-semibold tabular-nums">{item.code}</span>
                    <span className="min-w-0 flex-1 truncate font-semibold">{item.title}</span>
                    <ArrowUpRight
                      className="size-3.5 shrink-0 text-muted-foreground group-hover/link:text-foreground"
                      aria-hidden="true"
                    />
                  </span>
                  {item.text ? <span className="truncate text-muted-foreground text-sm">{item.text}</span> : null}
                  <span className="flex gap-2 text-muted-foreground text-xs tabular-nums">
                    {item.range ? <span>{item.range}</span> : null}
                    {item.seconds === null ? null : <span>{copy.seconds(item.seconds, item.mark ?? '')}</span>}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-1 pb-2 text-muted-foreground text-sm" data-testid="links-empty">
          {empty}
        </p>
      )}
    </section>
  )
}
