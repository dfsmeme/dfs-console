import { Button } from '@dfs/ui/components/ui/button'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { copyText } from '@dfs/ui/lib/clipboard'
import { cn } from '@dfs/ui/lib/utils'
import { Check, ChevronDown, ChevronUp, Copy } from 'lucide-react'
import {
  createContext,
  type HTMLAttributes,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { flushSync } from 'react-dom'
import { COLLAPSED_LINES, clippedHeight } from '@/lib/long-message'
import { threadTimelineCopy } from '../../copy/components/chat/thread-timeline'
import { useCopy } from '../../lib/language'
import { Markdown, READING } from './markdown'
import type { TimelineScroll } from './use-approval-scroll'

export const TimelineScrollContext = createContext<RefObject<TimelineScroll> | null>(null)

const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export function MessageTime({ at }: { at: number | undefined }) {
  if (at === undefined) return null
  const date = new Date(at)
  return (
    <time
      dateTime={date.toISOString()}
      title={date.toLocaleString()}
      className="font-normal text-muted-foreground text-xs tabular-nums"
    >
      {clock.format(at)}
    </time>
  )
}

export function CopyRawButton({ text, className }: { text: string; className?: string }) {
  const copy = useCopy(threadTimelineCopy)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])
  const run = async () => {
    if (await copyText(text)) setCopied(true)
    else toastManager.add({ title: copy.copyRawFailed, type: 'error' })
  }
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      onClick={() => void run()}
      aria-label={copied ? copy.copiedRaw : copy.copyRaw}
      title={copied ? copy.copiedRaw : copy.copyRaw}
      data-copy-raw
      className={cn('text-muted-foreground', className)}
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
    </Button>
  )
}

export const REVEAL_ON_HOVER =
  'opacity-0 transition-opacity group-hover/message:opacity-100 group-focus-within/message:opacity-100 [@media(hover:none)]:opacity-100'

export function LongUserMessage({
  length,
  text,
  at,
  className,
  ...menu
}: {
  length: number
  text: string
  at: number | undefined
  className?: string
} & HTMLAttributes<HTMLDivElement>) {
  const copy = useCopy(threadTimelineCopy)
  const scrollRef = useContext(TimelineScrollContext)
  const [open, setOpen] = useState(false)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const bodyId = useId()

  const bodyRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const body = bodyRef.current
    if (open || !body) return
    let frame = 0
    const clip = () => {
      frame = 0
      body.style.maxHeight = `${clippedHeight(body, COLLAPSED_LINES)}px`
    }
    clip()
    const observer = new ResizeObserver(() => {
      frame ||= requestAnimationFrame(clip)
    })
    observer.observe(body.firstElementChild ?? body)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      body.style.maxHeight = ''
    }
  }, [open])

  const toggle = () => {
    const scroll = scrollRef?.current
    const viewport = scroll?.viewportRef.current
    const anchor = open ? toggleRef.current : bodyRef.current
    if (scroll) scroll.atBottomRef.current = false
    if (!viewport || !anchor) {
      setOpen(!open)
      return
    }
    const before = anchor.getBoundingClientRect().top
    flushSync(() => setOpen(!open))
    viewport.scrollTop += anchor.getBoundingClientRect().top - before
    requestAnimationFrame(() => scroll?.onScroll())
  }

  return (
    <div
      data-long-message={open ? 'open' : 'closed'}
      {...menu}
      className={cn('w-full min-w-0 rounded-2xl rounded-ee-sm', className)}
    >
      <div className="flex items-center gap-2 ps-3 pe-2 pt-2 text-sm">
        <MessageTime at={at} />
        <CopyRawButton text={text} className="ms-auto" />
      </div>
      <div
        id={bodyId}
        ref={bodyRef}
        className={cn('min-w-0 px-3 pt-1 leading-relaxed', !open && 'overflow-hidden')}
        data-long-message-body
      >
        <Markdown text={text} className={cn('wrap-anywhere', READING)} />
      </div>
      <div className="px-1 pt-2 pb-1.5">
        <Button
          ref={toggleRef}
          variant="ghost"
          size="xs"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={toggle}
          data-long-message-toggle
          className="font-medium text-foreground/80 hover:bg-background/60"
        >
          {open ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
          {open ? copy.hideAll : copy.showAll(length)}
        </Button>
      </div>
    </div>
  )
}
