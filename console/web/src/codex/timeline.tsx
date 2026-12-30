import { type EditLayer, freeLayerId, splitLayer } from '@dfs/contracts'
import { AutoField } from '@dfs/ui/components/auto-field'
import { IconAction } from '@dfs/ui/components/icon-action'
import { Button } from '@dfs/ui/components/ui/button'
import { Slider } from '@dfs/ui/components/ui/slider'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { useArmed } from '@dfs/ui/lib/use-armed'
import { cn } from '@dfs/ui/lib/utils'
import { Clapperboard, Scissors, SkipBack, SkipForward, Trash2, Undo2 } from 'lucide-react'
import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react'
import type { LayerPut, TimelineView } from '../../../shared/codex-panel'
import { codexPageCopy } from '../copy/codex/page'
import { codexViewsCopy } from '../copy/codex/views'
import { Stale, Waiting, Whole } from './area'
import { changedLayers } from './changes'
import { reasonOf, usePanel } from './data'
import { NumberInput } from './number'
import { QuoteButton, useScope } from './scope'
import { layerItem, refreshed, type Selected } from './selection'
import { Toggle } from './toggle'
import { cutsOf, endOf, lanesOf, lengthOf } from './tracks'

const POLL_MS = 2500
const FRAME_DELAY_MS = 350

const KIND_STYLE: Record<EditLayer['kind'], string> = {
  video: 'bg-info/16 border-info/40',
  image: 'bg-success/16 border-success/40',
  audio: 'bg-muted border-border',
  text: 'bg-warning/16 border-warning/40',
  motion: 'bg-primary/10 border-primary/30',
}

interface Step {
  after: string
  put: LayerPut[]
  remove: string[]
}

export function TimelinePane({
  shown,
  onData,
  onFresh,
}: {
  shown: boolean
  onData: (data: TimelineView) => void
  onFresh: (fresh: boolean) => void
}) {
  const page = useCopy(codexPageCopy)
  const { timeline: copy, ...all } = useCopy(codexViewsCopy)
  const { client, project, say, onAway, onThread, choose } = useScope()
  const [at, setAt] = useState(0)
  const [picked, setPicked] = useState<Selected | null>(null)
  const chosen = picked?.id ?? null
  const [changed, setChanged] = useState<ReadonlySet<string>>(new Set())
  const [step, setStep] = useState<Step | null>(null)
  const [captions, setCaptions] = useState(true)
  const [busy, setBusy] = useState(false)
  useEffect(() => () => choose(null), [choose])
  const before = useRef<EditLayer[] | null>(null)
  const own = useRef<ReadonlySet<string>>(new Set())
  const { data, error, reload } = usePanel(client, project.id, 'timeline', {
    every: POLL_MS,
    onAway,
    onThread: (thread) => {
      onThread(thread)
      if (shown) onFresh(true)
    },
    onData: (next) => {
      const [last, mine] = [before.current, own.current]
      setChanged((known) => changedLayers(last, next.layers, mine, known))
      before.current = next.layers
      own.current = new Set()
      setPicked((now) => (now && refreshed([now], next)[0]) ?? null)
      onData(next)
    },
  })
  useEffect(() => {
    if (!shown) return
    void reload()
    return () => onFresh(false)
  }, [shown, reload, onFresh])

  if (!data) return <Waiting error={error} reload={reload} />
  if (!data.engine) return <Whole icon={<Clapperboard />} title={copy.noEngine} description={copy.noEngineDesc} />
  if (data.problem) return <Whole icon={<Clapperboard />} title={page.readFailed} description={data.problem} status />
  const { revision, layers } = data

  const apply = async (put: LayerPut[], remove: string[], back: Omit<Step, 'after'> | null) => {
    if (!revision) return
    own.current = new Set([...put.map(({ layer }) => layer.id), ...remove])
    try {
      const reply = await client.change(project.id, { action: 'timeline', revision, put, remove })
      if (reply.ok) {
        say(null)
        setStep(back && reply.revision ? { ...back, after: reply.revision } : null)
      } else say(reply.conflict ? copy.conflict : page.saveFailed(reply.error))
    } catch (problem) {
      say(page.saveFailed(reasonOf(problem)))
    }
    await reload()
  }
  const edit = (old: EditLayer, next: EditLayer) => apply([{ layer: next }], [], { put: [{ layer: old }], remove: [] })

  if (revision && !layers.length)
    return (
      <Whole icon={<Clapperboard />} title={copy.emptyTitle}>
        <Toggle label={copy.captions} checked={captions} onChange={setCaptions} />
        <Button
          size="lg"
          loading={busy}
          onClick={async () => {
            setBusy(true)
            try {
              const reply = await client.change(project.id, { action: 'rough-cut', captions })
              say(reply.ok ? null : copy.roughFailed(reply.error))
              await reload()
            } catch (problem) {
              say(copy.roughFailed(reasonOf(problem)))
            } finally {
              setBusy(false)
            }
          }}
        >
          {copy.rough}
        </Button>
      </Whole>
    )

  const length = lengthOf(layers, data.video)
  const now = Math.min(at, length)
  const layer = layers.find(({ id }) => id === chosen) ?? null
  const cuts = cutsOf(layers, length)
  const frame = 1 / (data.video?.fps ?? 30)

  return (
    <div
      className={cn(
        'grid w-full max-w-[75rem] grid-cols-1 items-start gap-4 p-4',
        revision && '@5xl:grid-cols-[minmax(0,1fr)_21rem]',
      )}
    >
      <div className="flex min-w-0 flex-col gap-3">
        <Stale error={error} reload={reload} />
        <Frame
          at={Math.min(now, Math.max(0, length - frame))}
          stamp={revision ?? ''}
          video={data.video}
          shown={shown}
        />
        <div className="flex flex-wrap items-center gap-1">
          <IconAction
            label={copy.previous}
            onClick={() => setAt(cuts.findLast((cut) => cut < now - 0.001) ?? 0)}
            disabled={now <= 0}
          >
            <SkipBack />
          </IconAction>
          <IconAction
            label={copy.next}
            onClick={() => setAt(cuts.find((cut) => cut > now + 0.001) ?? length)}
            disabled={now >= length}
          >
            <SkipForward />
          </IconAction>
          <Slider
            className="order-first mx-2 min-w-0 basis-full py-1 @lg:order-none @lg:flex-1 @lg:py-0 [&>[data-slot=slider-control]]:min-w-0!"
            getAriaLabel={() => copy.position}
            min={0}
            max={length}
            step={0.05}
            value={now}
            onValueChange={(next) => setAt(Array.isArray(next) ? (next[0] ?? 0) : (next as number))}
          />
          <span className="mx-auto shrink-0 text-muted-foreground text-sm tabular-nums">
            {now.toFixed(1)} / {length.toFixed(1)}
          </span>
          {revision ? (
            <QuoteButton
              label={copy.quoteMoment}
              item={{ kind: 'moment', id: now.toFixed(2), at: Math.round(now * 100) / 100, revision }}
            />
          ) : null}
          {step && step.after === revision ? (
            <IconAction label={all.undo} onClick={() => void apply(step.put, step.remove, null)}>
              <Undo2 />
            </IconAction>
          ) : null}
        </div>
        {revision ? (
          <Tracks
            layers={layers}
            length={length}
            at={now}
            chosen={chosen}
            changed={changed}
            onAt={setAt}
            onChoose={(id) => {
              const found = layers.find((other) => other.id === id)
              const item = found ? layerItem(found, revision) : null
              setPicked(item)
              choose(item)
              setChanged((known) => new Set([...known].filter((other) => other !== id)))
            }}
          />
        ) : (
          <p className="text-muted-foreground text-sm">{copy.otherEngine}</p>
        )}
      </div>
      {revision &&
        (layer ? (
          <Inspector
            key={layer.id}
            layer={layer}
            revision={revision}
            at={now}
            onEdit={(next) => void edit(layer, next)}
            onSplit={() => {
              const id = freeLayerId(layers.map((other) => other.id))
              const parts = splitLayer(layer, now, id)
              if (!parts) return
              const index = layers.indexOf(layer) + 1
              void apply([{ layer: parts[0] }, { layer: parts[1], index }], [], { put: [{ layer }], remove: [id] })
            }}
            onRemove={() => {
              setPicked(null)
              choose(null)
              void apply([], [layer.id], { put: [{ layer, index: layers.indexOf(layer) }], remove: [] })
            }}
          />
        ) : (
          <p className="text-muted-foreground text-sm">{copy.chooseClip}</p>
        ))}
    </div>
  )
}

function Frame({
  at,
  stamp,
  video,
  shown,
}: {
  at: number
  stamp: string
  video: TimelineView['video']
  shown: boolean
}) {
  const { timeline: copy } = useCopy(codexViewsCopy)
  const { client, project } = useScope()
  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!shown) return
    let current = true
    setLoading(true)
    const timer = setTimeout(() => {
      client.image({ project: project.id, source: 'still', at: Math.round(at * 100) / 100 }, stamp).then(
        (next) => {
          if (!current) return
          setUrl(next)
          setError(null)
          setLoading(false)
        },
        (problem) => {
          if (!current) return
          setError(reasonOf(problem))
          setLoading(false)
        },
      )
    }, FRAME_DELAY_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [client, project.id, at, stamp, shown])

  const ratio = video ? video.width / video.height : 16 / 9
  return (
    <div
      className="relative mx-auto max-h-[50vh] w-full overflow-hidden rounded-lg bg-black"
      style={{ aspectRatio: ratio, maxWidth: `calc(50vh * ${ratio})` } satisfies CSSProperties}
    >
      {url ? <img src={url} alt={copy.frame} className="size-full object-contain" draggable={false} /> : null}
      {loading ? (
        <span className="absolute end-2 top-2 rounded-md bg-black/60 p-1.5 text-white" role="status">
          <Spinner className="size-4" />
        </span>
      ) : null}
      {error ? (
        <p className="absolute inset-x-0 bottom-0 bg-black/75 px-3 py-1.5 text-sm text-white" role="alert">
          {copy.frameFailed(error)}
        </p>
      ) : null}
    </div>
  )
}

function Tracks({
  layers,
  length,
  at,
  chosen,
  changed,
  onAt,
  onChoose,
}: {
  layers: readonly EditLayer[]
  length: number
  at: number
  chosen: string | null
  changed: ReadonlySet<string>
  onAt: (at: number) => void
  onChoose: (id: string) => void
}) {
  const { timeline: copy } = useCopy(codexViewsCopy)
  const share = (seconds: number) => `${(seconds / length) * 100}%`
  const place = useCallback(
    (event: { clientX: number; currentTarget: HTMLElement }) => {
      const box = event.currentTarget.getBoundingClientRect()
      onAt(Math.min(length, Math.max(0, ((event.clientX - box.left) / box.width) * length)))
    },
    [length, onAt],
  )
  return (
    <section
      aria-label={copy.layers}
      className="relative max-h-56 overflow-y-auto overflow-x-hidden rounded-lg border bg-card p-1"
    >
      <div
        className="relative flex flex-col gap-1"
        onPointerDown={(event) => {
          if (!(event.target as HTMLElement).closest('button')) place(event)
        }}
      >
        {lanesOf(layers).map((lane) => (
          <div key={lane[0]?.id} className="relative h-7">
            {lane.map((layer) => {
              const name = layer.name || (layer.kind === 'text' ? layer.text : '') || copy.kinds[layer.kind]
              return (
                <button
                  key={layer.id}
                  type="button"
                  data-testid="layer"
                  data-layer={layer.id}
                  aria-pressed={chosen === layer.id}
                  aria-label={copy.clip(name, layer.start, endOf(layer))}
                  title={changed.has(layer.id) ? copy.changed : name}
                  className={cn(
                    'absolute inset-y-0 min-w-1 cursor-pointer truncate rounded-md border px-1.5 text-start text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    KIND_STYLE[layer.kind],
                    layer.hidden && 'opacity-40',
                    changed.has(layer.id) && 'border-info border-dashed',
                    chosen === layer.id && 'ring-2 ring-ring',
                  )}
                  style={{ left: share(layer.start), width: share(layer.duration) }}
                  onClick={() => {
                    onChoose(layer.id)
                    if (at < layer.start || at >= endOf(layer)) onAt(layer.start)
                  }}
                >
                  {name}
                </button>
              )
            })}
          </div>
        ))}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 w-px bg-destructive"
          style={{ left: share(at) }}
        />
      </div>
    </section>
  )
}

function Inspector({
  layer,
  revision,
  at,
  onEdit,
  onSplit,
  onRemove,
}: {
  layer: EditLayer
  revision: string
  at: number
  onEdit: (layer: EditLayer) => void
  onSplit: () => void
  onRemove: () => void
}) {
  const { timeline: copy, ...all } = useCopy(codexViewsCopy)
  const { armed, arm, disarm, label } = useArmed()
  const set = (change: Partial<EditLayer>) => onEdit({ ...layer, ...change } as EditLayer)
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-3" data-testid="inspector">
      <div className="flex items-end gap-2">
        <span className="shrink-0 pb-1.5 text-muted-foreground text-sm">{copy.kinds[layer.kind]}</span>
        <TextInput label={copy.name} value={layer.name} oneLine onSave={(name) => set({ name })} />
        <QuoteButton item={layerItem(layer, revision)} />
      </div>
      {layer.kind === 'text' ? (
        <TextInput label={copy.text} value={layer.text} onSave={(text) => text.trim() && set({ text })} />
      ) : null}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2">
        <NumberInput label={copy.start} value={layer.start} onChange={(start) => set({ start })} />
        <NumberInput
          label={copy.duration}
          value={layer.duration}
          min={0.01}
          onChange={(duration) => set({ duration })}
        />
        {'from' in layer ? (
          <>
            <NumberInput label={copy.from} value={layer.from} onChange={(from) => set({ from })} />
            <NumberInput
              label={copy.speed}
              value={layer.speed}
              min={0.1}
              max={4}
              onChange={(speed) => set({ speed })}
            />
          </>
        ) : null}
        {'volume' in layer ? (
          <NumberInput label={copy.volume} value={layer.volume} max={4} onChange={(volume) => set({ volume })} />
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Toggle label={copy.hidden} checked={layer.hidden} onChange={(hidden) => set({ hidden })} />
        <Button
          size="sm"
          variant="outline"
          disabled={at <= layer.start + 0.01 || at >= endOf(layer) - 0.01}
          onClick={onSplit}
        >
          <Scissors />
          {copy.split}
        </Button>
        <Button
          size="sm"
          variant={armed ? 'destructive' : 'ghost'}
          className="ms-auto"
          onBlur={disarm}
          onClick={armed ? onRemove : arm}
        >
          <Trash2 />
          {armed ? label(all.confirmRemove) : all.remove}
        </Button>
      </div>
    </section>
  )
}

function TextInput({
  label,
  value,
  oneLine,
  onSave,
}: {
  label: string
  value: string
  oneLine?: boolean
  onSave: (text: string) => void
}) {
  return (
    <AutoField
      label={label}
      placeholder={label}
      size="sm"
      oneLine={oneLine}
      value={value}
      version={0}
      onSave={async (text) => {
        onSave(text)
        return { ok: true }
      }}
    />
  )
}
