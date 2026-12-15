import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { type ReactNode, type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { frameThumbUrl, frameUrl } from '@/lib/api'
import { tierThumbWidth } from '../../../shared/api'
import { frameViewCopy } from '../copy/board/frame-view'
import { watchThumb } from './watch-thumb'

const NEAR_MARGIN = '800px 0px'

export interface FrameHandle {
  document: () => Document | null
  scale: () => number
}

function useNear(lazy: boolean) {
  const box = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(!lazy)
  useEffect(() => {
    const element = box.current
    if (!lazy || !element) return
    const observer = new IntersectionObserver((entries) => setNear(entries.at(-1)?.isIntersecting ?? false), {
      rootMargin: NEAR_MARGIN,
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [lazy])
  return { box, near }
}

function useWidth(box: { current: HTMLElement | null }) {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    setWidth(element.clientWidth)
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element)
    return () => observer.disconnect()
  }, [box])
  return width
}

type ThumbState = { kind: 'asking' } | { kind: 'live' } | { kind: 'image'; url: string }

function useThumb(source: string | null): ThumbState {
  const [answer, setAnswer] = useState<{ source: string; state: ThumbState } | null>(null)
  const [image, setImage] = useState<string | null>(null)
  useEffect(() => {
    if (!source) return
    const answered = (state: ThumbState) => setAnswer({ source, state })
    return watchThumb(source, {
      live: () => answered({ kind: 'live' }),
      image: (blob) => {
        const url = URL.createObjectURL(blob)
        setImage(url)
        answered({ kind: 'image', url })
      },
    })
  }, [source])
  useEffect(() => {
    if (!image) return
    return () => URL.revokeObjectURL(image)
  }, [image])
  if (!source) return { kind: 'live' }
  if (answer?.source === source) return answer.state
  return image ? { kind: 'image', url: image } : { kind: 'asking' }
}

export function FrameView({
  shot,
  frame,
  version,
  width,
  height,
  lazy = true,
  thumb = false,
  className,
  handle,
  onShown,
  children,
}: {
  shot: string
  frame: string
  version?: number
  width: number
  height: number
  lazy?: boolean
  thumb?: boolean
  className?: string
  handle?: Ref<FrameHandle>
  onShown?: () => void
  children?: ReactNode
}) {
  const copy = useCopy(frameViewCopy)

  const { box, near } = useNear(lazy)
  const boxWidth = useWidth(box)
  const scale = boxWidth / width
  const wanted = frameUrl(shot, frame, version)
  const [shown, setShown] = useState<string | null>(null)
  const frames = useRef(new Map<string, HTMLIFrameElement>())
  const thumbSource = thumb && near && boxWidth > 0 ? frameThumbUrl(shot, frame, tierThumbWidth(boxWidth, width)) : null
  const still = useThumb(thumbSource)
  const [stillShown, setStillShown] = useState<string | null>(null)
  const live = !thumb || still.kind === 'live'

  useImperativeHandle(handle, () => ({
    document: () => (shown ? (frames.current.get(shown)?.contentDocument ?? null) : null),
    scale: () => scale,
  }))

  const sources = near && live ? [...new Set([shown, wanted])].filter((source) => source !== null) : []

  useEffect(() => {
    if (!near || !live) setShown(null)
  }, [near, live])

  return (
    <div
      ref={box}
      className={cn('relative w-full overflow-hidden rounded-lg bg-muted', className)}
      style={{ aspectRatio: `${width} / ${height}` }}
      data-testid="frame"
      data-shot={shot}
      data-thumb={still.kind === 'image' || undefined}
      data-loaded={(still.kind === 'image' ? stillShown === still.url : shown === wanted) || undefined}
    >
      {still.kind === 'image' ? (
        <img
          src={still.url}
          alt=""
          draggable={false}
          onLoad={() => setStillShown(still.url)}
          className="pointer-events-none absolute inset-0 size-full"
        />
      ) : null}
      {sources.map((source) => (
        <iframe
          key={source}
          ref={(element) => {
            if (element) frames.current.set(source, element)
            else frames.current.delete(source)
          }}
          src={source}
          title={copy.keyframe(shot)}
          sandbox="allow-same-origin"
          tabIndex={-1}
          scrolling="no"
          onLoad={() => {
            if (source !== wanted) return
            setShown(source)
            onShown?.()
          }}
          className={cn(
            'pointer-events-none absolute top-0 left-0 max-w-none origin-top-left border-0',
            source === shown ? 'opacity-100' : 'opacity-0',
          )}
          style={{ width, height, transform: `scale(${scale})`, colorScheme: 'normal' }}
        />
      ))}
      {children}
    </div>
  )
}
