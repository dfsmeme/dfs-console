import { IconAction } from '@dfs/ui/components/icon-action'
import { Dialog, DialogPopup, DialogTitle } from '@dfs/ui/components/ui/dialog'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronLeft, ChevronRight, Play } from 'lucide-react'
import { type KeyboardEvent, useState } from 'react'
import { coverUrl, exampleThumbUrl, exampleUrl } from '@/lib/api'
import { useHostModal } from '@/lib/host'
import { exampleThumbWidth, type StyleDetail } from '../../../shared/api'
import { itemDetailCopy } from '../copy/library/item-detail'
import { useThumb } from './example-rail'
import { ShownCover } from './shown-cover'

export interface Shot {
  id: string
  name: string
  kind: 'image' | 'video'
  full: string
  thumb: ((width: number) => string) | null
}

const COVER_SHOT = 'cover'
const MAIN_WIDTH = 960
const STRIP_WIDTH = 160

export function shotsOf(style: StyleDetail, coverName: string): Shot[] {
  const cover: Shot[] = style.cover
    ? [{ id: COVER_SHOT, name: coverName, kind: 'image', full: coverUrl(style), thumb: null }]
    : []
  const examples = style.examples.flatMap((example): Shot[] =>
    example.kind === 'audio'
      ? []
      : [
          {
            id: example.id,
            name: example.caption || example.name,
            kind: example.kind,
            full: exampleUrl(style.id, example.id),
            thumb: (width) => exampleThumbUrl(style.id, example.id, exampleThumbWidth(width)),
          },
        ],
  )
  return [...cover, ...examples]
}

function ShotImage({ shot, width, className }: { shot: Shot; width: number; className: string }) {
  const still = useThumb(shot.thumb?.(width) ?? null)
  if (shot.thumb && still.kind === 'asking') return <span className={className} />
  const url = still.kind === 'image' ? still.url : null
  if (!url && shot.kind === 'video')
    return (
      <video src={shot.full} preload="metadata" muted playsInline className={cn('pointer-events-none', className)} />
    )
  return <img src={url ?? shot.full} alt={shot.name} draggable={false} className={className} />
}

function Enlarged({
  shots,
  at,
  onAt,
}: {
  shots: readonly Shot[]
  at: number | null
  onAt: (at: number | null) => void
}) {
  const copy = useCopy(itemDetailCopy)
  const [shown, setShown] = useState(0)
  if (at !== null && at !== shown) setShown(at)
  useHostModal(at !== null, () => onAt(null))
  const shot = shots[shown]
  const move = (step: number) => onAt((shown + step + shots.length) % shots.length)
  const onKeyDown = (event: KeyboardEvent) => {
    if (shots.length < 2 || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
    event.preventDefault()
    move(event.key === 'ArrowLeft' ? -1 : 1)
  }
  return (
    <Dialog open={at !== null} onOpenChange={(open) => !open && onAt(null)}>
      <DialogPopup
        className="h-[min(88svh,60rem)] max-w-[min(94vw,100rem)] max-sm:h-full"
        onKeyDown={onKeyDown}
        data-shot-large={shot?.id}
      >
        <div className="flex h-12 shrink-0 items-center gap-1 border-b ps-4 pe-12">
          <DialogTitle className="min-w-0 flex-1 truncate font-medium text-sm leading-5">{shot?.name}</DialogTitle>
          {shots.length > 1 ? (
            <>
              <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
                {shown + 1} / {shots.length}
              </span>
              <IconAction label={copy.previous} onClick={() => move(-1)} data-shot-previous>
                <ChevronLeft />
              </IconAction>
              <IconAction label={copy.next} onClick={() => move(1)} data-shot-next>
                <ChevronRight />
              </IconAction>
            </>
          ) : null}
        </div>
        <div className="flex min-h-0 flex-1 items-center justify-center p-3">
          {shot?.kind === 'video' ? (
            <video key={shot.id} src={shot.full} controls autoPlay className="size-full object-contain">
              <track kind="captions" />
            </video>
          ) : shot ? (
            <img key={shot.id} src={shot.full} alt={shot.name} className="size-full object-contain" />
          ) : null}
        </div>
      </DialogPopup>
    </Dialog>
  )
}

export function Shots({ style }: { style: StyleDetail }) {
  const copy = useCopy(itemDetailCopy)
  const [chosen, setChosen] = useState<string | null>(null)
  const [large, setLarge] = useState<number | null>(null)
  const shots = shotsOf(style, copy.cover)
  const at = Math.max(
    0,
    shots.findIndex((shot) => shot.id === chosen),
  )
  const shot = shots[at]
  if (!shot)
    return style.shownCover ? (
      <div className="flex aspect-video w-full items-center justify-center overflow-hidden rounded-xl border bg-muted">
        <ShownCover style={style} alt={style.name} />
      </div>
    ) : null
  return (
    <div className="flex min-w-0 flex-col gap-2" data-shots={shots.length}>
      <button
        type="button"
        className="relative block aspect-video w-full cursor-zoom-in overflow-hidden rounded-xl border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={copy.enlarge(shot.name)}
        title={shot.name}
        onClick={() => setLarge(at)}
        data-shot={shot.id}
      >
        <ShotImage key={shot.id} shot={shot} width={MAIN_WIDTH} className="block size-full object-contain" />
        {shot.kind === 'video' ? (
          <span className="absolute inset-0 m-auto flex size-11 items-center justify-center rounded-full bg-black/64 text-white">
            <Play className="size-5 fill-current" aria-hidden="true" />
          </span>
        ) : null}
      </button>
      {shots.length > 1 ? (
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(4rem,1fr))] gap-1.5 p-0">
          {shots.map((each) => (
            <li key={each.id} className="min-w-0">
              <button
                type="button"
                aria-pressed={each.id === shot.id}
                aria-label={copy.show(each.name)}
                title={each.name}
                onClick={() => setChosen(each.id)}
                className={cn(
                  'block aspect-video w-full cursor-pointer overflow-hidden rounded-md border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  each.id === shot.id && 'border-primary/60 ring-2 ring-primary/60',
                )}
                data-shot-thumb={each.id}
              >
                <ShotImage shot={each} width={STRIP_WIDTH} className="block size-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <Enlarged shots={shots} at={large} onAt={setLarge} />
    </div>
  )
}
