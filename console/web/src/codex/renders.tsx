import { ChoiceSelect } from '@dfs/ui/components/choice-select'
import { Button } from '@dfs/ui/components/ui/button'
import { Progress } from '@dfs/ui/components/ui/progress'
import { clock } from '@dfs/ui/lib/clock'
import { useCopy } from '@dfs/ui/lib/language'
import { Clapperboard, X } from 'lucide-react'
import { useState } from 'react'
import { type PanelRender, RENDER_CHOICES, type RenderChoice } from '../../../shared/codex-panel'
import { codexViewsCopy } from '../copy/codex/views'
import { Stale, Waiting, Whole } from './area'
import { reasonOf, usePanel } from './data'
import { Picture, Player } from './picture'
import { QuoteButton, useScope } from './scope'
import { timeText } from './time'

const POLL_MS = 2500

export function RendersPane() {
  const { renders: copy } = useCopy(codexViewsCopy)
  const { client, project, say, onAway, onThread } = useScope()
  const [quality, setQuality] = useState<RenderChoice>('standard')
  const [busy, setBusy] = useState(false)
  const [watching, setWatching] = useState<string | null>(null)
  const { data, error, reload } = usePanel(client, project.id, 'renders', { every: POLL_MS, onAway, onThread })

  if (!data) return <Waiting error={error} reload={reload} />
  const { active } = data

  const run = async (change: Parameters<typeof client.change>[1], failed: (reason: string) => string) => {
    setBusy(true)
    try {
      const reply = await client.change(project.id, change)
      say(reply.ok ? null : failed(reply.error))
      await reload()
    } catch (problem) {
      say(failed(reasonOf(problem)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col gap-3 p-4">
      <Stale error={error} reload={reload} />
      {active ? (
        <section className="flex flex-col gap-2 rounded-xl border bg-card p-3" data-testid="rendering">
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-medium text-sm">{copy.active(active.round)}</span>
            <span className="text-muted-foreground text-sm tabular-nums">
              {active.percent === null ? '' : `${Math.round(active.percent)}%`}
              {active.etaMs ? ` · ${copy.left(timeText(active.etaMs / 1000))}` : ''}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || active.phase === 'canceling'}
              onClick={() => void run({ action: 'cancel-render' }, copy.cancelFailed)}
            >
              <X />
              {active.phase === 'canceling' ? copy.canceling : copy.cancel}
            </Button>
          </div>
          <Progress value={active.percent} aria-label={copy.active(active.round)} />
        </section>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <ChoiceSelect
            label={copy.quality}
            className="w-28"
            value={quality}
            choices={RENDER_CHOICES.map((value) => ({ value, label: copy[value] }))}
            onChange={(next) => setQuality(next as RenderChoice)}
          />
          <Button
            size="sm"
            loading={busy}
            disabled={!data.ready}
            onClick={() => void run({ action: 'render', name: '', quality }, copy.startFailed)}
          >
            <Clapperboard />
            {copy.start}
          </Button>
          {data.problem ? <p className="w-full text-muted-foreground text-sm">{data.problem}</p> : null}
        </div>
      )}
      {data.records.length ? (
        <ol className="flex flex-col gap-2">
          {data.records.map((record) => (
            <RenderRow
              key={record.id}
              record={record}
              open={watching === record.id}
              onOpen={() => setWatching(watching === record.id ? null : record.id)}
            />
          ))}
        </ol>
      ) : active ? null : (
        <Whole icon={<Clapperboard />} title={copy.empty} />
      )}
    </div>
  )
}

function RenderRow({ record, open, onOpen }: { record: PanelRender; open: boolean; onOpen: () => void }) {
  const { renders: copy } = useCopy(codexViewsCopy)
  const { client, project } = useScope()
  const result =
    record.result === 'done'
      ? record.playable
        ? copy.done
        : copy.missing
      : record.result === 'failed'
        ? copy.failed
        : copy.canceled
  return (
    <li className="flex flex-col gap-2 rounded-xl border bg-card p-2" data-testid="render" data-render={record.id}>
      <div className="flex items-center gap-3">
        {record.playable ? (
          <Picture
            client={client}
            project={project.id}
            source="render"
            id={record.id}
            className="h-11 w-18 shrink-0 rounded-md"
          />
        ) : (
          <span className="h-11 w-18 shrink-0 rounded-md bg-muted" aria-hidden />
        )}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium text-sm">{record.name || copy.round(record.round)}</span>
          <span className="truncate text-muted-foreground text-sm">
            {[
              copy.round(record.round),
              result,
              record.duration ? timeText(record.duration) : null,
              record.width && record.height ? `${record.width}×${record.height}` : null,
              clock(record.at),
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
        {record.playable ? (
          <Button size="sm" variant="ghost" aria-expanded={open} onClick={onOpen}>
            {open ? copy.close : copy.watch}
          </Button>
        ) : null}
        <QuoteButton item={{ kind: 'render', id: record.id, name: record.name || copy.round(record.round) }} />
      </div>
      {record.failure ? (
        <p className="px-1 text-destructive-foreground text-sm wrap-break-word">{record.failure}</p>
      ) : null}
      {open ? <Player client={client} project={project.id} source="render" id={record.id} /> : null}
    </li>
  )
}
