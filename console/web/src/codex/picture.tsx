import { Button } from '@dfs/ui/components/ui/button'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ImageOff, Play } from 'lucide-react'
import { useEffect, useRef, useState, type VideoHTMLAttributes } from 'react'
import { codexViewsCopy } from '../copy/codex/views'
import { type PanelClient, reasonOf } from './data'

export function Picture({
  client,
  project,
  source,
  id,
  at,
  large,
  alt = '',
  className,
}: {
  client: PanelClient
  project: string
  source: 'asset' | 'frame' | 'render'
  id: string
  at?: number
  large?: boolean
  alt?: string
  className?: string
}) {
  const box = useRef<HTMLSpanElement>(null)
  const [seen, setSeen] = useState(false)
  const [url, setUrl] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    if (!box.current) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setSeen(true)
      },
      { rootMargin: '200px' },
    )
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!seen) return
    let current = true
    setMissing(false)
    client.image({ project, source, id, ...(at === undefined ? {} : { at }), ...(large ? { large } : {}) }).then(
      (next) => current && setUrl(next),
      () => current && setMissing(true),
    )
    return () => {
      current = false
    }
  }, [client, project, source, id, at, large, seen])

  return (
    <span
      ref={box}
      className={cn('flex items-center justify-center overflow-hidden bg-muted text-muted-foreground', className)}
    >
      {url && !missing ? (
        <img src={url} alt={alt} className="size-full object-contain" draggable={false} />
      ) : missing ? (
        <ImageOff className="size-4 opacity-60" aria-hidden />
      ) : null}
    </span>
  )
}

export function Player({
  client,
  project,
  source,
  id,
  onTime,
}: {
  client: PanelClient
  project: string
  source: 'asset' | 'render'
  id: string
  onTime?: (at: number) => void
}) {
  const copy = useCopy(codexViewsCopy)
  const [url, setUrl] = useState<string | null>(null)
  const [share, setShare] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const loading = useRef<AbortController | null>(null)

  useEffect(
    () => () => {
      loading.current?.abort()
    },
    [],
  )
  useEffect(() => {
    if (!url) return
    return () => URL.revokeObjectURL(url)
  }, [url])

  const load = async () => {
    const controller = new AbortController()
    loading.current = controller
    setError(null)
    setShare(0)
    try {
      const blob = await client.media({ project, source, id }, setShare, controller.signal)
      controller.signal.throwIfAborted()
      setUrl(URL.createObjectURL(blob))
    } catch (problem) {
      if (!controller.signal.aborted) setError(reasonOf(problem))
    } finally {
      if (!controller.signal.aborted) setShare(null)
    }
  }

  const video: VideoHTMLAttributes<HTMLVideoElement> = {
    controls: true,
    autoPlay: true,
    playsInline: true,
    onTimeUpdate: (event) => onTime?.(event.currentTarget.currentTime),
    onError: () => setError(copy.cannotPlay),
  }

  return (
    <div className="relative aspect-video max-h-[45vh] w-full overflow-hidden rounded-lg bg-black">
      {url ? (
        <video {...video} src={url} className="size-full object-contain" />
      ) : (
        <>
          <Picture client={client} project={project} source={source} id={id} className="size-full bg-black" />
          <div className="absolute inset-0 flex items-center justify-center">
            {share === null ? (
              <Button
                size="icon-xl"
                className="border-white/40 bg-white text-black hover:bg-white/90"
                aria-label={copy.play}
                onClick={() => void load()}
              >
                <Play />
              </Button>
            ) : (
              <span
                className="flex items-center gap-2 rounded-md bg-black/70 px-2.5 py-1 text-sm text-white"
                role="status"
              >
                <Spinner />
                {copy.percent(Math.round(share * 100))}
              </span>
            )}
          </div>
        </>
      )}
      {error ? (
        <p className="absolute inset-x-0 bottom-0 bg-black/75 px-3 py-1.5 text-sm text-white" role="alert">
          {copy.playFailed(error)}
        </p>
      ) : null}
    </div>
  )
}
