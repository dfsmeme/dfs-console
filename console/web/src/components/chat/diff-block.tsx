import { Button } from '@dfs/ui/components/ui/button'
import { Dialog, DialogClose, DialogPopup, DialogTitle } from '@dfs/ui/components/ui/dialog'
import { cn } from '@dfs/ui/lib/utils'
import { Maximize2, X } from 'lucide-react'
import { type ReactNode, type RefObject, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { type ChangedSpan, changedSpans, type DiffRow, diffRows, firstChange, longestNumber } from '@/lib/diff-rows'
import { diffBlockCopy } from '../../copy/components/chat/diff-block'
import { useCopy } from '../../lib/language'

const ROW_TONES: Record<DiffRow['kind'], string> = {
  add: 'text-success-foreground',
  del: 'text-destructive-foreground',
  hunk: 'text-info-foreground',
  context: '',
  meta: 'text-muted-foreground',
}

const ROW_FILLS: Partial<Record<DiffRow['kind'], string>> = {
  add: 'bg-success/10',
  del: 'bg-destructive/10',
}

const MARK_TONES: Partial<Record<DiffRow['kind'], string>> = {
  add: 'bg-success/25',
  del: 'bg-destructive/25',
}

const REVEAL_MARGIN_PX = 24

function RowText({
  row,
  span,
  first,
  wrap,
}: {
  row: DiffRow
  span: ChangedSpan | undefined
  first: boolean
  wrap: boolean
}) {
  const className = wrap
    ? 'min-w-0 flex-1 whitespace-pre-wrap break-words ps-[calc(--spacing(2)+2ch)] pe-3 -indent-[2ch]'
    : 'whitespace-pre ps-2 pe-3'
  if (!span) return <span className={className}>{row.text || ' '}</span>
  return (
    <span className={className}>
      {row.text.slice(0, span.start)}
      <mark data-first-change={first || undefined} className={cn('rounded-sm text-inherit', MARK_TONES[row.kind])}>
        {row.text.slice(span.start, span.end)}
      </mark>
      {row.text.slice(span.end)}
    </span>
  )
}

function firstChangeHidden(element: HTMLElement) {
  const target = element.querySelector<HTMLElement>('[data-first-change]')
  if (!target) return false
  return target.getBoundingClientRect().right > element.getBoundingClientRect().right - REVEAL_MARGIN_PX
}

function revealFirstChange(element: HTMLElement) {
  const target = element.querySelector<HTMLElement>('[data-first-change]')
  if (!target) return
  const frame = element.getBoundingClientRect()
  const rect = target.getBoundingClientRect()
  if (rect.bottom > frame.bottom) element.scrollTop += rect.top - frame.top - rect.height * 2
}

function useRevealFirstChange(
  box: RefObject<HTMLElement | null>,
  enabled: boolean,
  diff: unknown,
  wrap: boolean,
  onWrap: () => void,
) {
  useLayoutEffect(() => {
    const element = box.current
    if (!enabled || !element || diff === null) return
    const reveal = () => {
      if (!wrap && firstChangeHidden(element)) onWrap()
      else revealFirstChange(element)
    }
    if (element.clientWidth > 0) {
      reveal()
      return
    }
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === 0) return
      observer.disconnect()
      reveal()
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [box, enabled, diff, wrap, onWrap])
}

function Gutter({ width, kind, children }: { width: string; kind: DiffRow['kind'] | null; children?: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      data-diff-gutter
      style={{ width }}
      className="sticky start-0 z-1 flex shrink-0 select-none border-e bg-background"
    >
      <span
        className={cn(
          'flex-1 pe-1.5 text-end text-muted-foreground/70 tabular-nums',
          kind ? ROW_FILLS[kind] : undefined,
        )}
      >
        {children}
      </span>
    </span>
  )
}

function EdgeRow({ gutter }: { gutter: string | null }) {
  return (
    <div aria-hidden="true" className="flex h-1.5 w-full">
      {gutter ? <Gutter width={gutter} kind={null} /> : null}
    </div>
  )
}

function DiffLines({ rows, reveal = false, className }: { rows: DiffRow[]; reveal?: boolean; className?: string }) {
  const copy = useCopy(diffBlockCopy)

  const box = useRef<HTMLElement>(null)
  const widest = longestNumber(rows)
  const gutter = widest ? `${String(widest).length + 2}ch` : null
  const spans = useMemo(() => (reveal ? changedSpans(rows) : new Map<number, ChangedSpan>()), [rows, reveal])
  const first = useMemo(() => (reveal ? firstChange(rows, spans) : null), [rows, spans, reveal])
  const [wrap, setWrap] = useState(false)
  const wrapLines = useCallback(() => setWrap(true), [])
  useRevealFirstChange(box, reveal, first, wrap, wrapLines)
  return (
    <section
      ref={box}
      aria-label={copy.changes}
      data-diff-wrap={wrap || undefined}
      className={cn('overflow-auto rounded-md border bg-background font-mono text-[11px] leading-relaxed', className)}
    >
      <div className={wrap ? 'w-full' : 'w-max min-w-full'}>
        <EdgeRow gutter={gutter} />
        {rows.map((row) => {
          const isFirst = first?.key === row.key
          return (
            <div
              key={row.key}
              data-first-change={isFirst && !first?.span ? true : undefined}
              className={cn('flex w-full', ROW_TONES[row.kind], ROW_FILLS[row.kind])}
            >
              {gutter ? (
                <Gutter width={gutter} kind={row.kind}>
                  {row.number ?? ''}
                </Gutter>
              ) : null}
              <RowText row={row} span={spans.get(row.key)} first={isFirst} wrap={wrap} />
            </div>
          )
        })}
        <EdgeRow gutter={gutter} />
      </div>
    </section>
  )
}

function DiffDialog({
  rows,
  title,
  open,
  onClose,
  footer,
}: {
  rows: DiffRow[]
  title: string
  open: boolean
  onClose: () => void
  footer?: ReactNode
}) {
  const copy = useCopy(diffBlockCopy)

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogPopup
        aria-label={copy.allChanges(title)}
        showCloseButton={false}
        bottomStickOnMobile={false}
        className="h-fit max-h-[88vh] w-[min(72rem,94vw)] max-w-none"
      >
        <div className="flex shrink-0 items-center gap-2 border-b py-1.5 ps-4 pe-1.5">
          <DialogTitle className="min-w-0 flex-1 truncate font-medium font-mono text-foreground text-xs" title={title}>
            {title}
          </DialogTitle>
          <DialogClose render={<Button variant="ghost" size="icon-sm" aria-label={copy.close} />}>
            <X />
          </DialogClose>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden p-3">
          <DiffLines
            rows={rows}
            className={cn('text-xs', footer ? 'max-h-[calc(88vh-8rem)]' : 'max-h-[calc(88vh-4.5rem)]')}
          />
        </div>
        {footer ? (
          <div
            className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-t px-4 py-3"
            data-diff-dialog-footer
          >
            {footer}
          </div>
        ) : null}
      </DialogPopup>
    </Dialog>
  )
}

export function DiffBlock({
  diff,
  title,
  className,
  dialogFooter,
}: {
  diff: string
  title?: string
  className?: string
  dialogFooter?: ReactNode
}) {
  const copy = useCopy(diffBlockCopy)

  const rows = useMemo(() => diffRows(diff), [diff])
  const [open, setOpen] = useState(false)
  if (!title) return <DiffLines rows={rows} reveal className={cn('max-h-72', className)} />
  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      <DiffLines rows={rows} reveal className="max-h-72" />
      <div className="flex justify-end">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => setOpen(true)}
          className="-me-1 text-muted-foreground"
        >
          <Maximize2 />
          {copy.viewAll}
        </Button>
      </div>
      <DiffDialog rows={rows} title={title} open={open} onClose={() => setOpen(false)} footer={dialogFooter} />
    </div>
  )
}
