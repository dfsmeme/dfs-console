import { ErrorText } from '@dfs/ui/components/error-text'
import { FullscreenButton } from '@dfs/ui/components/fullscreen-button'
import { IconAction } from '@dfs/ui/components/icon-action'
import { Toggle } from '@dfs/ui/components/ui/toggle'
import {
  blurryInFullscreen,
  FULLSCREEN_BAR,
  FULLSCREEN_IDLE,
  FULLSCREEN_ROOT,
  useFullscreen,
  useFullscreenKey,
  useIdle,
  useStageClick,
} from '@dfs/ui/lib/fullscreen'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { Expand, ExternalLink, Shrink } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useHostVisible } from '@/lib/host'
import { imageViewCopy } from '../copy/library/image-view'

function PanStage({ src, title, onError }: { src: string; title: string; onError: () => void }) {
  const frame = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  return (
    <div
      ref={frame}
      className="absolute inset-0 grid cursor-grab overflow-auto overscroll-contain active:cursor-grabbing"
      onPointerDown={(event) => {
        if (event.pointerType !== 'mouse' || !frame.current) return
        drag.current = {
          x: event.clientX,
          y: event.clientY,
          left: frame.current.scrollLeft,
          top: frame.current.scrollTop,
        }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        const start = drag.current
        if (!start || !frame.current) return
        frame.current.scrollLeft = start.left - (event.clientX - start.x)
        frame.current.scrollTop = start.top - (event.clientY - start.y)
      }}
      onPointerUp={() => {
        drag.current = null
      }}
      onPointerCancel={() => {
        drag.current = null
      }}
      data-image-zoomed
    >
      <img src={src} alt={title} className="m-auto block max-w-none select-none" draggable={false} onError={onError} />
    </div>
  )
}

export function ImageView({
  src,
  title,
  source,
  originalHref,
  originalWidth,
  onZoom,
  actions,
}: {
  src: string
  title: string
  source: string
  originalHref: string
  originalWidth: number | null
  onZoom: (zoomed: boolean) => void
  actions?: (view: { blurry: boolean }) => ReactNode
}) {
  const copy = useCopy(imageViewCopy)

  const [zoomed, setZoomed] = useState(false)
  const [shownWidth, setShownWidth] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const fullscreen = useFullscreen()
  const idle = useIdle(fullscreen)
  const stageClick = useStageClick(() => {}, fullscreen)
  const visible = useHostVisible()
  useFullscreenKey(fullscreen, visible)
  const zoom = useRef(onZoom)
  zoom.current = onZoom
  const { active } = fullscreen

  const zoomedNow = useRef(zoomed)
  zoomedNow.current = zoomed
  useEffect(() => {
    if (active || !zoomedNow.current) return
    setZoomed(false)
    zoom.current(false)
  }, [active])

  const changeZoom = (next: boolean) => {
    setZoomed(next)
    onZoom(next)
  }
  const onError = () => setError(copy.cantShow)

  return (
    <div
      ref={fullscreen.ref}
      className={cn('flex flex-col gap-2', active && FULLSCREEN_ROOT, idle && FULLSCREEN_IDLE)}
      data-image-view
      data-fullscreen={active || undefined}
    >
      <div
        className={cn('relative w-full overflow-hidden', active ? 'absolute inset-0 bg-black' : 'rounded-xl')}
        data-player={source}
      >
        {active && zoomed ? (
          <PanStage key={src} src={src} title={title} onError={onError} />
        ) : (
          <img
            src={src}
            alt={title}
            className={cn(
              'w-full object-contain',
              active ? 'absolute inset-0 size-full' : 'max-h-[60vh] rounded-xl border bg-muted',
            )}
            draggable={false}
            onLoad={(event) => setShownWidth(event.currentTarget.naturalWidth || null)}
            onError={onError}
          />
        )}
        {zoomed && active ? null : (
          <button
            type="button"
            className="absolute inset-0 cursor-default outline-none"
            aria-label={title}
            tabIndex={-1}
            onClick={stageClick}
            data-image-stage
          />
        )}
      </div>
      <div
        className={cn('flex flex-col gap-2', active && FULLSCREEN_BAR, idle && 'pointer-events-none opacity-0')}
        data-fullscreen-bar={active || undefined}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {active ? (
            <Toggle variant="outline" size="sm" pressed={zoomed} onPressedChange={changeZoom} data-image-zoom>
              {zoomed ? <Shrink /> : <Expand />}
              {zoomed ? copy.fit : copy.originalSize}
            </Toggle>
          ) : null}
          {actions?.({ blurry: blurryInFullscreen(active, shownWidth, originalWidth) })}
          <div className="ms-auto flex items-center gap-0.5">
            {active ? null : (
              <IconAction
                label={copy.openOriginal}
                render={<a href={originalHref} target="_blank" rel="noreferrer" />}
                data-open-original
              >
                <ExternalLink />
              </IconAction>
            )}
            <FullscreenButton fullscreen={fullscreen} />
          </div>
        </div>
        {error ? (
          <p className="text-destructive-foreground text-xs">
            <ErrorText text={error} />
          </p>
        ) : null}
      </div>
    </div>
  )
}
