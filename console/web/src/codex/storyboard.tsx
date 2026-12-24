import { AutoField } from '@dfs/ui/components/auto-field'
import { IconAction } from '@dfs/ui/components/icon-action'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { useArmed } from '@dfs/ui/lib/use-armed'
import { cn } from '@dfs/ui/lib/utils'
import { ArrowDown, ArrowUp, ChevronRight, FileImage, Film, Plus, Trash2, Undo2, X } from 'lucide-react'
import { type ReactNode, useId, useRef, useState } from 'react'
import type { BoardMaterial, BoardPanel, BoardView } from '../../../shared/codex-panel'
import { codexPageCopy } from '../copy/codex/page'
import { codexViewsCopy } from '../copy/codex/views'
import { Stale, Waiting, Whole } from './area'
import { changedPanels } from './changes'
import { reasonOf, usePanel } from './data'
import { Picture } from './picture'
import { QuoteButton, useScope } from './scope'

const POLL_MS = 2500

export const plainMaterial = ({ id, what, ref, segment, doubt, make }: BoardMaterial) => ({
  id,
  what,
  ref,
  segment,
  doubt,
  ...(make ? { make } : {}),
})

export const linesOf = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

export function StoryboardPane({
  onData,
  onPick,
}: {
  onData: (view: 'storyboard', data: BoardView) => void
  onPick: (panel: BoardPanel, number: number) => void
}) {
  const page = useCopy(codexPageCopy)
  const copy = useCopy(codexViewsCopy)
  const { client, project, say, onAway, onThread } = useScope()
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [changed, setChanged] = useState<ReadonlySet<string>>(new Set())
  const before = useRef<BoardView | null>(null)
  const { data, error, reload } = usePanel(client, project.id, 'storyboard', {
    every: POLL_MS,
    onAway,
    onThread,
    onData: (next) => {
      const last = before.current
      setChanged((known) => changedPanels(last, next, known))
      before.current = next
      onData('storyboard', next)
    },
  })

  if (!data) return <Waiting error={error} reload={reload} />

  const send = async (ops: Record<string, unknown>[], label: string) => {
    try {
      const reply = await client.change(project.id, { action: 'storyboard', ops, label })
      await reload()
      if (reply.ok) say(null)
      return reply
    } catch (problem) {
      const text = reasonOf(problem)
      say(page.saveFailed(text))
      return { ok: false as const, conflict: false, error: text }
    }
  }
  const act = async (ops: Record<string, unknown>[], label: string) => {
    const reply = await send(ops, label)
    if (!reply.ok) say(page.saveFailed(reply.error))
  }
  const undo = async () => {
    try {
      const reply = await client.change(project.id, { action: 'undo-storyboard' })
      say(reply.ok ? null : copy.undoFailed(reply.error))
      await reload()
    } catch (problem) {
      say(copy.undoFailed(reasonOf(problem)))
    }
  }
  const locked = data.readOnlyReason !== null

  if (!data.panels.length)
    return (
      <Whole icon={<Film />} title={copy.board.empty}>
        {locked ? null : (
          <Button size="lg" onClick={() => void act([{ op: 'add_panels', panels: [{}] }], copy.board.labels.add)}>
            <Plus />
            {copy.board.add}
          </Button>
        )}
      </Whole>
    )

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-2 p-4">
      <Stale error={error} reload={reload} />
      {data.readOnlyReason ? <p className="text-muted-foreground text-sm">{data.readOnlyReason}</p> : null}
      {locked ? null : (
        <div className="flex items-center justify-between gap-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void act([{ op: 'add_panels', panels: [{}] }], copy.board.labels.add)}
          >
            <Plus />
            {copy.board.add}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!data.undo}
            title={data.undo ? copy.undoWhat(data.undo) : undefined}
            onClick={() => void undo()}
          >
            <Undo2 />
            {copy.undo}
          </Button>
        </div>
      )}
      <ol className="flex flex-col gap-2">
        {data.panels.map((panel, at) => (
          <PanelCard
            key={panel.id}
            panel={panel}
            number={at + 1}
            open={open.has(panel.id)}
            changed={changed.has(panel.id)}
            locked={locked}
            onOpen={() => {
              setOpen((known) => {
                const next = new Set(known)
                if (!next.delete(panel.id)) next.add(panel.id)
                return next
              })
              setChanged((known) => new Set([...known].filter((id) => id !== panel.id)))
            }}
            onSave={(fields, version) =>
              send([{ op: 'update_panel', id: panel.id, version, ...fields }], copy.board.labels.edit)
            }
            onMove={(step) => {
              const rest = data.panels.filter(({ id }) => id !== panel.id)
              const after = rest[at + step - 1]?.id ?? null
              void act([{ op: 'move_panel', id: panel.id, after }], copy.board.labels.move)
            }}
            first={at === 0}
            last={at === data.panels.length - 1}
            onAdd={() => void act([{ op: 'add_panels', panels: [{}], after: panel.id }], copy.board.labels.add)}
            onRemove={() =>
              void act([{ op: 'remove_panel', id: panel.id, version: panel.version }], copy.board.labels.remove)
            }
            onDrop={(material) =>
              void act(
                [
                  {
                    op: 'update_panel',
                    id: panel.id,
                    version: panel.version,
                    materials: panel.materials.filter(({ id }) => id !== material.id).map(plainMaterial),
                  },
                ],
                copy.board.labels.material,
              )
            }
            onPick={() => onPick(panel, at + 1)}
          />
        ))}
      </ol>
    </div>
  )
}

interface CardProps {
  panel: BoardPanel
  number: number
  open: boolean
  changed: boolean
  locked: boolean
  first: boolean
  last: boolean
  onOpen: () => void
  onSave: (
    fields: Record<string, unknown>,
    version: number,
  ) => Promise<{ ok: true } | { ok: false; conflict: boolean; error: string }>
  onMove: (step: -1 | 1) => void
  onAdd: () => void
  onRemove: () => void
  onDrop: (material: BoardMaterial) => void
  onPick: () => void
}

function PanelCard({ panel, number, open, changed, locked, onOpen, ...actions }: CardProps) {
  const { board: copy } = useCopy(codexViewsCopy)
  const all = useCopy(codexViewsCopy)
  const { armed, arm, disarm, label } = useArmed()
  const body = useId()
  const voice = panel.lines.map((line) => line.text).join('\n')
  const cover = panel.materials.find((material) => material.ref?.kind === 'asset')
  const name = panel.name || copy.unnamed
  return (
    <li className="rounded-xl border bg-card" data-testid="panel" data-panel={panel.id}>
      <div className="flex items-center gap-2 p-2">
        <button
          type="button"
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg p-1 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-expanded={open}
          aria-controls={body}
          onClick={onOpen}
        >
          <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground', open && 'rotate-90')} aria-hidden />
          <span className="w-5 shrink-0 text-center text-muted-foreground text-sm tabular-nums">{number}</span>
          <MaterialPicture material={cover} className="h-10 w-16 shrink-0 rounded-md" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex min-w-0 items-center gap-2">
              <span className={cn('truncate font-medium text-sm', !panel.name && 'text-muted-foreground')}>{name}</span>
              {changed ? <Badge variant="info">{copy.changed}</Badge> : null}
            </span>
            <span className="truncate text-muted-foreground text-sm">{voice || panel.visual}</span>
          </span>
        </button>
        <QuoteButton item={{ kind: 'panel', id: panel.id, name: panel.name, number, version: panel.version }} />
      </div>
      {open ? (
        <div id={body} className="flex flex-col gap-3 border-t p-3">
          <Row label={copy.name}>
            <AutoField
              oneLine
              size="sm"
              label={copy.name}
              value={panel.name}
              version={panel.version}
              disabled={locked}
              onSave={(text, version) => actions.onSave({ name: text }, version)}
            />
          </Row>
          <Row label={copy.voice}>
            <AutoField
              label={copy.voice}
              value={voice}
              version={panel.version}
              disabled={locked}
              testId="voice"
              onSave={(text, version) => actions.onSave({ lines: linesOf(text) }, version)}
            />
          </Row>
          <Row label={copy.visual}>
            <AutoField
              label={copy.visual}
              value={panel.visual}
              version={panel.version}
              disabled={locked}
              onSave={(text, version) => actions.onSave({ visual: text }, version)}
            />
          </Row>
          <Row label={copy.materials}>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              {panel.materials.map((material) => (
                <div key={material.id} className="flex min-w-0 items-center gap-2">
                  <MaterialPicture material={material} className="h-9 w-14 shrink-0 rounded-md" />
                  <span className="min-w-0 flex-1 truncate text-sm">
                    {material.state?.label || material.what}
                    {material.segment ? (
                      <span className="text-muted-foreground">
                        {' '}
                        {all.seconds(`${material.segment.start}–${material.segment.end}`)}
                      </span>
                    ) : null}
                  </span>
                  {locked ? null : (
                    <IconAction label={copy.drop} onClick={() => actions.onDrop(material)}>
                      <X />
                    </IconAction>
                  )}
                </div>
              ))}
              {panel.materials.length ? null : <p className="text-muted-foreground text-sm">{copy.noMaterial}</p>}
              {locked ? null : (
                <Button size="sm" variant="outline" className="self-start" onClick={actions.onPick}>
                  <FileImage />
                  {copy.pick}
                </Button>
              )}
            </div>
          </Row>
          <Row label={copy.notes}>
            <AutoField
              label={copy.notes}
              value={panel.notes}
              version={panel.version}
              disabled={locked}
              onSave={(text, version) => actions.onSave({ notes: text }, version)}
            />
          </Row>
          {locked ? null : (
            <div className="flex flex-wrap items-center gap-1">
              <IconAction label={copy.up} disabled={actions.first} onClick={() => actions.onMove(-1)}>
                <ArrowUp />
              </IconAction>
              <IconAction label={copy.down} disabled={actions.last} onClick={() => actions.onMove(1)}>
                <ArrowDown />
              </IconAction>
              <Button size="sm" variant="ghost" onClick={actions.onAdd}>
                <Plus />
                {copy.addBelow}
              </Button>
              <Button
                size="sm"
                variant={armed ? 'destructive' : 'ghost'}
                className="ms-auto"
                onBlur={disarm}
                onClick={armed ? actions.onRemove : arm}
              >
                <Trash2 />
                {armed ? label(all.confirmRemove) : all.remove}
              </Button>
            </div>
          )}
        </div>
      ) : null}
    </li>
  )
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 @lg:flex-row @lg:gap-3">
      <span className="shrink-0 text-muted-foreground text-sm @lg:w-20 @lg:pt-1.5">{label}</span>
      {children}
    </div>
  )
}

function MaterialPicture({ material, className }: { material: BoardMaterial | undefined; className: string }) {
  const { client, project } = useScope()
  if (material?.ref?.kind !== 'asset') return <span className={cn('bg-muted', className)} aria-hidden />
  const { assetId } = material.ref
  const { segment, media } = material
  return segment && media?.kind === 'video' ? (
    <Picture
      client={client}
      project={project.id}
      source="frame"
      id={assetId}
      at={(segment.start + segment.end) / 2}
      className={className}
    />
  ) : (
    <Picture client={client} project={project.id} source="asset" id={assetId} className={className} />
  )
}
