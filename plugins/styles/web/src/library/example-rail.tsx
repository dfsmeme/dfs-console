import { localized } from '@dfs/contracts'
import { useCopy } from '@dfs/ui/lib/language'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { exampleThumbUrl, exampleUrl } from '@/lib/api'
import { EXAMPLE_THUMB_SCALE, exampleThumbWidth, type StyleExample } from '../../../shared/api'
import type { SectionInfo } from '../../../shared/sections'
import { exampleRailCopy } from '../copy/library/example-rail'
import { type Draft, metaOf } from './draft'

const RETRY_FALLBACK_S = 3

type ThumbState = { kind: 'asking' } | { kind: 'live' } | { kind: 'image'; url: string }

function useWidth() {
  const box = useRef<HTMLButtonElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    setWidth(element.clientWidth)
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return { box, width }
}

export function useThumb(source: string | null): ThumbState {
  const [answer, setAnswer] = useState<{ source: string; state: ThumbState } | null>(null)
  const [image, setImage] = useState<string | null>(null)
  useEffect(() => {
    if (!source) return
    const abort = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const answered = (state: ThumbState) => setAnswer({ source, state })
    const ask = async () => {
      try {
        const res = await fetch(source, { signal: abort.signal })
        if (res.status === 202) {
          answered({ kind: 'live' })
          const wait = Number(res.headers.get('retry-after')) || RETRY_FALLBACK_S
          timer = setTimeout(() => void ask(), wait * 1000)
          return
        }
        if (res.status !== 200) return answered({ kind: 'live' })
        const blob = await res.blob()
        if (abort.signal.aborted) return
        const url = URL.createObjectURL(blob)
        setImage(url)
        answered({ kind: 'image', url })
      } catch {
        if (!abort.signal.aborted) answered({ kind: 'live' })
      }
    }
    void ask()
    return () => {
      abort.abort()
      clearTimeout(timer)
    }
  }, [source])
  useEffect(() => {
    if (!image) return
    return () => URL.revokeObjectURL(image)
  }, [image])
  if (!source) return { kind: 'asking' }
  if (answer?.source === source) return answer.state
  return image ? { kind: 'image', url: image } : { kind: 'asking' }
}

function Still({ styleId, example, width }: { styleId: string; example: StyleExample; width: number }) {
  const source = width > 0 ? exampleThumbUrl(styleId, example.id, exampleThumbWidth(width * EXAMPLE_THUMB_SCALE)) : null
  const still = useThumb(source)
  const alt = example.caption || example.name
  if (still.kind === 'image') return <img src={still.url} alt={alt} className="block h-auto w-full" data-rail-thumb />
  if (still.kind === 'asking') return <span className="block aspect-video w-full" />
  if (example.kind === 'video')
    return (
      <video
        src={exampleUrl(styleId, example.id)}
        preload="metadata"
        muted
        playsInline
        className="pointer-events-none block h-auto w-full"
        data-rail-live
      />
    )
  return (
    <img
      src={exampleUrl(styleId, example.id)}
      alt={alt}
      loading="lazy"
      decoding="async"
      width={Math.round(width)}
      className="block h-auto w-full"
      data-rail-live
    />
  )
}

function RailItem({
  styleId,
  example,
  caption,
  section,
  onOpen,
}: {
  styleId: string
  example: StyleExample
  caption: string
  section: string | null
  onOpen: () => void
}) {
  const copy = useCopy(exampleRailCopy)

  const { box, width } = useWidth()
  return (
    <li className="flex min-w-0 flex-col gap-1.5" data-rail-example={example.id}>
      <button
        ref={box}
        type="button"
        className="block w-full cursor-pointer overflow-hidden rounded-lg border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={copy.viewExample(caption || example.name)}
        onClick={onOpen}
      >
        <Still styleId={styleId} example={example} width={width} />
      </button>
      <p className="min-w-0 text-muted-foreground text-xs leading-4 wrap-anywhere">
        {section ? <span className="text-foreground">{section} · </span> : null}
        {caption || example.name}
      </p>
    </li>
  )
}

export function railOrder(
  examples: readonly StyleExample[],
  sectionOf: (example: StyleExample) => string | null,
  focused: string | null,
) {
  const shown = examples.filter((example) => example.kind !== 'audio')
  if (!focused) return shown
  return [
    ...shown.filter((example) => sectionOf(example) === focused),
    ...shown.filter((example) => sectionOf(example) !== focused),
  ]
}

export function ExampleRail({
  styleId,
  examples,
  draft,
  sections,
  focused,
  onOpen,
}: {
  styleId: string
  examples: readonly StyleExample[]
  draft: Draft
  sections: readonly SectionInfo[]
  focused: string | null
  onOpen: (id: string) => void
}) {
  const copy = useCopy(exampleRailCopy)

  const sectionOf = (example: StyleExample) => metaOf(draft, example).section
  const ordered = railOrder(examples, sectionOf, focused)
  const sectionName = (id: string | null) =>
    id ? localized(sections.find((item) => item.id === id)?.name ?? id) : null
  return (
    <aside
      aria-label={copy.examples}
      className="sticky top-0 max-h-[calc(100svh-5rem)] min-w-0 overflow-y-auto"
      data-example-rail={ordered.length}
    >
      {ordered.length ? (
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(min(14rem,100%),1fr))] items-start gap-3 p-0">
          {ordered.map((example) => {
            const meta = metaOf(draft, example)
            return (
              <RailItem
                key={example.id}
                styleId={styleId}
                example={example}
                caption={meta.caption}
                section={localized(sectionName(meta.section))}
                onOpen={() => onOpen(example.id)}
              />
            )
          })}
        </ul>
      ) : (
        <p className="text-muted-foreground text-sm" data-rail-empty>
          {examples.length ? copy.noMedia : copy.none}
        </p>
      )}
    </aside>
  )
}
