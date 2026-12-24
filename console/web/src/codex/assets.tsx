import { ChoiceSelect } from '@dfs/ui/components/choice-select'
import { IconAction } from '@dfs/ui/components/icon-action'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Input } from '@dfs/ui/components/ui/input'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ArrowLeft, ChevronLeft, ChevronRight, Film, FolderPlus, Images, Music, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { type BoardView, PANEL_ASSETS_PAGE, PANEL_TOOLS, type PanelAsset } from '../../../shared/codex-panel'
import { codexPageCopy } from '../copy/codex/page'
import { codexViewsCopy } from '../copy/codex/views'
import { Stale, Waiting, Whole } from './area'
import { reasonOf, usePanel } from './data'
import { NumberInput } from './number'
import { Picture, Player } from './picture'
import { QuoteButton, useScope } from './scope'
import type { Selected } from './selection'
import { plainMaterial } from './storyboard'
import { timeText } from './time'
import { Toggle } from './toggle'

const POLL_MS = 10_000
const SEARCH_DELAY_MS = 300

export interface PickFor {
  id: string
  label: string
}

export function AssetsPane({ pickFor, onPicked }: { pickFor: PickFor | null; onPicked: () => void }) {
  const { assets: copy } = useCopy(codexViewsCopy)
  const { client, project, onAway, onThread } = useScope()
  const [typed, setTyped] = useState('')
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('')
  const [mine, setMine] = useState(false)
  const [offset, setOffset] = useState(0)
  const [open, setOpen] = useState<PanelAsset | null>(null)
  const { data, error, reload } = usePanel(client, project.id, 'assets', {
    every: POLL_MS,
    params: { query, kind, mine, offset },
    onAway,
    onThread,
  })

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(typed.trim())
      setOffset(0)
    }, SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [typed])

  const banner = pickFor ? (
    <div className="flex items-center gap-2 rounded-lg bg-info/8 px-3 py-1.5 text-info-foreground text-sm">
      <span className="min-w-0 flex-1 truncate">{copy.picking(pickFor.label)}</span>
      <Button size="xs" variant="ghost" onClick={onPicked}>
        <X />
        {copy.cancelPick}
      </Button>
    </div>
  ) : null

  if (open) {
    const shown = data?.assets.find(({ id }) => id === open.id) ?? open
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-3 p-4">
        {banner}
        <AssetDetail
          key={shown.id}
          asset={shown}
          pickFor={pickFor}
          onBack={() => setOpen(null)}
          onPicked={() => {
            setOpen(null)
            onPicked()
          }}
          reload={reload}
        />
      </div>
    )
  }

  const filtered = query !== '' || kind !== '' || mine
  return (
    <div className="mx-auto flex min-h-full w-full max-w-6xl flex-col gap-3 p-4">
      {banner}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          size="sm"
          className="min-w-40 flex-1"
          aria-label={copy.search}
          placeholder={copy.search}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
        <ChoiceSelect
          label={copy.kind}
          className="w-24"
          value={kind || 'all'}
          choices={[
            { value: 'all', label: copy.all },
            { value: 'video', label: copy.video },
            { value: 'image', label: copy.image },
            { value: 'audio', label: copy.audio },
          ]}
          onChange={(next) => {
            setKind(next === 'all' ? '' : next)
            setOffset(0)
          }}
        />
        <Toggle
          label={copy.mine}
          checked={mine}
          onChange={(next) => {
            setMine(next)
            setOffset(0)
          }}
        />
      </div>
      {data ? <Stale error={error} reload={reload} /> : null}
      {!data ? (
        <Waiting error={error} reload={reload} />
      ) : !data.assets.length ? (
        filtered ? (
          <p className="text-muted-foreground text-sm">{copy.none}</p>
        ) : (
          <Whole icon={<Images />} title={copy.empty} description={copy.emptyDesc} />
        )
      ) : (
        <>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3">
            {data.assets.map((asset) => (
              <li key={asset.id} className="min-w-0">
                <button
                  type="button"
                  data-testid="asset"
                  className="flex w-full cursor-pointer flex-col gap-1.5 rounded-lg text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => setOpen(asset)}
                >
                  <Cover asset={asset} />
                  <span className="w-full truncate text-sm" title={asset.name}>
                    {asset.name}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between gap-2 text-muted-foreground text-sm">
            {copy.total(data.total)}
            {data.total > PANEL_ASSETS_PAGE ? (
              <span className="flex items-center gap-1">
                <IconAction
                  label={copy.before}
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - PANEL_ASSETS_PAGE))}
                >
                  <ChevronLeft />
                </IconAction>
                <IconAction
                  label={copy.after}
                  disabled={offset + PANEL_ASSETS_PAGE >= data.total}
                  onClick={() => setOffset(offset + PANEL_ASSETS_PAGE)}
                >
                  <ChevronRight />
                </IconAction>
              </span>
            ) : null}
          </div>
        </>
      )}
    </div>
  )
}

function Cover({ asset, className }: { asset: PanelAsset; className?: string }) {
  const { assets: copy } = useCopy(codexViewsCopy)
  const { client, project } = useScope()
  return (
    <span className={cn('relative block aspect-video w-full overflow-hidden rounded-lg bg-muted', className)}>
      {asset.picture || asset.media === 'image' ? (
        <Picture client={client} project={project.id} source="asset" id={asset.id} className="size-full" />
      ) : (
        <span className="flex size-full items-center justify-center text-muted-foreground">
          {asset.media === 'audio' ? <Music className="size-5" /> : <Film className="size-5" />}
        </span>
      )}
      {asset.duration ? (
        <span className="absolute end-1 bottom-1 rounded-sm bg-black/70 px-1 text-white text-xs tabular-nums">
          {timeText(asset.duration)}
        </span>
      ) : null}
      {asset.used ? (
        <Badge variant="secondary" className="absolute start-1 top-1">
          {copy.inProject}
        </Badge>
      ) : null}
    </span>
  )
}

function AssetDetail({
  asset,
  pickFor,
  onBack,
  onPicked,
  reload,
}: {
  asset: PanelAsset
  pickFor: PickFor | null
  onBack: () => void
  onPicked: () => void
  reload: () => Promise<void>
}) {
  const page = useCopy(codexPageCopy)
  const { assets: copy } = useCopy(codexViewsCopy)
  const { client, project, say, selected, update } = useScope()
  const [at, setAt] = useState(0)
  const [span, setSpan] = useState<{ start: number; end: number } | null>(null)
  const [panels, setPanels] = useState<BoardView['panels'] | null>(null)
  const [target, setTarget] = useState(pickFor?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const timed = (asset.media === 'video' || asset.media === 'audio') && asset.duration !== null
  const whole = asset.duration ?? 0

  useEffect(() => {
    let current = true
    client
      .call<{ data: BoardView | null }>(PANEL_TOOLS.view, { project: project.id, view: 'storyboard', stamp: null })
      .then(
        ({ data }) => current && setPanels(data?.panels ?? []),
        (problem) => current && say(page.refreshFailed(reasonOf(problem))),
      )
    return () => {
      current = false
    }
  }, [client, project.id, page, say])

  const quote: Selected = {
    kind: 'asset',
    id: asset.id,
    name: asset.name,
    start: span?.start ?? null,
    end: span?.end ?? null,
  }
  const change = (next: { start: number; end: number } | null) => {
    setSpan(next)
    setDone(false)
    if (selected.some((item) => item.kind === 'asset' && item.id === asset.id))
      update({ ...quote, start: next?.start ?? null, end: next?.end ?? null })
  }
  const bad = span !== null && span.end <= span.start

  const use = async () => {
    setBusy(true)
    try {
      const { data } = await client.call<{ data: BoardView | null }>(PANEL_TOOLS.view, {
        project: project.id,
        view: 'storyboard',
        stamp: null,
      })
      const panel = data?.panels.find(({ id }) => id === target)
      if (!panel) throw new Error(copy.choosePanel)
      const reply = await client.change(project.id, {
        action: 'storyboard',
        label: copy.use,
        ops: [
          {
            op: 'update_panel',
            id: panel.id,
            version: panel.version,
            materials: [
              ...panel.materials.map(plainMaterial),
              { ref: { kind: 'asset', assetId: asset.id }, ...(span ? { segment: span } : {}) },
            ],
          },
        ],
      })
      if (!reply.ok) throw new Error(reply.error)
      say(null)
      setDone(true)
      if (pickFor) onPicked()
    } catch (problem) {
      say(copy.failed(reasonOf(problem)))
    } finally {
      setBusy(false)
    }
  }

  const add = async () => {
    setBusy(true)
    try {
      const reply = await client.change(project.id, { action: 'add-asset', asset: asset.id })
      say(reply.ok ? null : copy.failed(reply.error))
      await reload()
    } catch (problem) {
      say(copy.failed(reasonOf(problem)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="flex items-center gap-2">
        <IconAction label={copy.back} onClick={onBack}>
          <ArrowLeft />
        </IconAction>
        <h2 className="min-w-0 flex-1 truncate font-medium text-sm" title={asset.name}>
          {asset.name}
        </h2>
        <QuoteButton item={quote} />
      </div>
      {asset.media === 'video' && asset.playable ? (
        <Player client={client} project={project.id} source="asset" id={asset.id} onTime={setAt} />
      ) : asset.media === 'image' ? (
        <Picture
          client={client}
          project={project.id}
          source="asset"
          id={asset.id}
          large
          alt={asset.name}
          className="aspect-video max-h-[45vh] w-full rounded-lg"
        />
      ) : (
        <Cover asset={asset} />
      )}
      <p className="text-muted-foreground text-sm tabular-nums">
        {[
          asset.width && asset.height ? `${asset.width}×${asset.height}` : null,
          asset.duration ? timeText(asset.duration) : null,
          asset.used ? copy.inProject : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {timed ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-28">
            <NumberInput
              label={copy.start}
              value={span?.start ?? 0}
              max={whole}
              onChange={(start) => change({ start, end: span?.end ?? whole })}
            />
          </div>
          <div className="w-28">
            <NumberInput
              label={copy.end}
              value={span?.end ?? whole}
              max={whole}
              onChange={(end) => change({ start: span?.start ?? 0, end })}
            />
          </div>
          {asset.media === 'video' ? (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => change({ start: rounded(at), end: span?.end ?? whole })}
              >
                {copy.takeStart}
              </Button>
              <Button size="sm" variant="outline" onClick={() => change({ start: span?.start ?? 0, end: rounded(at) })}>
                {copy.takeEnd}
              </Button>
            </>
          ) : null}
          {bad ? (
            <p className="w-full text-destructive-foreground text-sm" role="alert">
              {copy.badSegment}
            </p>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {pickFor || !panels?.length ? null : (
          <ChoiceSelect
            label={copy.useIn}
            className="w-44"
            value={target || 'none'}
            choices={[
              { value: 'none', label: copy.choosePanel, disabled: true },
              ...panels.map((panel, index) => ({
                value: panel.id,
                label: page.selection.panel(index + 1, panel.name),
              })),
            ]}
            onChange={(next) => {
              setTarget(next)
              setDone(false)
            }}
          />
        )}
        <Button size="sm" loading={busy} disabled={!target || bad || !panels?.length} onClick={() => void use()}>
          {copy.use}
        </Button>
        {asset.used ? null : (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void add()}>
            <FolderPlus />
            {copy.addToProject}
          </Button>
        )}
        {done ? (
          <span className="text-muted-foreground text-sm" role="status">
            {copy.added}
          </span>
        ) : null}
      </div>
    </>
  )
}

const rounded = (value: number) => Math.round(value * 100) / 100
