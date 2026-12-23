import { copyOf, segmentText } from '@dfs/contracts'
import { AutoField } from '@dfs/ui/components/auto-field'
import { Hint } from '@dfs/ui/components/hint'
import { materialRefOf, RefPicker } from '@dfs/ui/components/ref-picker'
import { Field } from '@dfs/ui/components/side'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Input } from '@dfs/ui/components/ui/input'
import { useCopy } from '@dfs/ui/lib/language'
import { Link2, Play, Plus, TriangleAlert, Unlink, X } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import type { PanelView, RefState } from '../../../shared/api'
import { fillCopy } from '../copy/board/fill'
import { materialsCopy } from '../copy/board/materials'
import { FillSelect } from './fill'
import { Picture } from './material-thumb'
import { playMaterial } from './play-material'
import { playLabel, playRequest } from './play-request'
import type { BoardWrite } from './use-board'

type Material = PanelView['materials'][number]

const bare = ({ id, what, ref, segment, doubt, make }: Material) => ({ id, what, ref, segment, doubt, make })

const relinked = (ref: Material['ref']) => ({ ref, segment: null, doubt: '', make: undefined })

function RefLine({ state }: { state: RefState }) {
  return (
    <span className="flex min-w-0 items-center gap-1 text-xs">
      {state.missing ? <TriangleAlert className="size-3.5 shrink-0 text-warning-foreground" /> : null}
      <span className={`min-w-0 truncate ${state.missing ? 'text-warning-foreground' : 'text-muted-foreground'}`}>
        {state.missing ?? state.label}
      </span>
    </span>
  )
}

function SegmentLines({ material }: { material: Material }) {
  const copy = useCopy(materialsCopy)

  if (!material.segment && !material.doubt) return null
  return (
    <div className="flex flex-col gap-0.5 text-xs" data-testid="material-segment">
      {material.segment ? (
        <span className="text-muted-foreground tabular-nums">
          {copy.segment} {segmentText(material.segment)}
        </span>
      ) : null}
      {material.segmentProblem ? <span className="text-warning-foreground">{material.segmentProblem}</span> : null}
      {material.doubt ? (
        <span className="text-warning-foreground wrap-anywhere">
          {copy.doubt}
          {material.doubt}
        </span>
      ) : null}
    </div>
  )
}

function fieldWrap(add: ReactNode, body: ReactNode) {
  return (
    <Field label={copyOf(materialsCopy).link} extra={add}>
      {body}
    </Field>
  )
}

export function Materials({
  panel,
  disabled,
  write,
  onPlay = playMaterial,
  wrap = fieldWrap,
  preview = false,
  choose = false,
}: {
  panel: PanelView
  disabled: boolean
  write: BoardWrite
  onPlay?: (material: Material) => void
  preview?: boolean
  choose?: boolean
  wrap?: (add: ReactNode, body: ReactNode) => ReactNode
}) {
  const copy = useCopy(materialsCopy)
  const fill = useCopy(fillCopy)

  const [picking, setPicking] = useState(choose)
  const [what, setWhat] = useState('')
  const save = (materials: unknown[], label: string, version = panel.version) =>
    write([{ op: 'update_panel', id: panel.id, version, materials }], label, { quietConflict: false })
  const change = (id: string, patch: Partial<ReturnType<typeof bare>>, label: string) =>
    void save(
      panel.materials.map((material) => (material.id === id ? { ...bare(material), ...patch } : bare(material))),
      label,
    )
  const add = () => {
    const text = what.trim()
    if (!text) return
    setWhat('')
    void save([...panel.materials.map(bare), { what: text, ref: null }], copy.add)
  }
  return wrap(
    <RefPicker
      open={picking}
      onOpenChange={setPicking}
      disabled={disabled}
      trigger={
        <Button variant="ghost" size="xs" data-testid="material-add">
          <Plus />
          {copy.choose}
        </Button>
      }
      onPick={(picked) =>
        void save([...panel.materials.map(bare), { what: picked.name, ref: materialRefOf(picked) }], copy.link)
      }
    />,
    <>
      <ul className="flex flex-col gap-1.5 empty:hidden">
        {panel.materials.map((material) => (
          <li key={material.id} className="flex flex-col gap-1 rounded-lg border p-2" data-testid="material">
            <div className="flex items-center gap-1">
              {preview ? (
                <button
                  type="button"
                  className="h-10 w-16 shrink-0 cursor-pointer rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => onPlay(material)}
                  aria-label={playLabel(material)}
                >
                  <Picture material={material} />
                </button>
              ) : null}
              <AutoField
                oneLine
                size="sm"
                value={material.what}
                version={panel.version}
                disabled={disabled}
                label={copy.what}
                onSave={(text, version) =>
                  write(
                    [
                      {
                        op: 'update_panel',
                        id: panel.id,
                        version,
                        materials: panel.materials.map((item) =>
                          item.id === material.id ? { ...bare(item), what: text.trim() } : bare(item),
                        ),
                      },
                    ],
                    copy.editWhat,
                    { quietConflict: true },
                  )
                }
              />
              <Hint label={copy.remove}>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  disabled={disabled}
                  aria-label={copy.removeWhat(material.what)}
                  onClick={() =>
                    void save(panel.materials.filter((item) => item.id !== material.id).map(bare), copy.removeMaterial)
                  }
                >
                  <X />
                </Button>
              </Hint>
            </div>
            <div className="flex items-center gap-1">
              <span className="flex min-w-0 flex-1 items-center gap-1.5">
                {material.state ? (
                  <RefLine state={material.state} />
                ) : (
                  <>
                    <Badge variant="warning" size="sm">
                      {copy.notYet}
                    </Badge>
                    <FillSelect
                      make={material.make}
                      disabled={disabled}
                      onChange={(make) => change(material.id, { make }, fill.change)}
                    />
                  </>
                )}
              </span>
              {material.ref && material.what ? (
                <Hint label={copy.unlink}>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    disabled={disabled}
                    aria-label={copy.unlink}
                    onClick={() => change(material.id, relinked(null), copy.unlinkMaterial)}
                  >
                    <Unlink />
                  </Button>
                </Hint>
              ) : null}
              {playRequest(material) ? (
                <Hint label={playLabel(material)}>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={playLabel(material)}
                    onClick={() => onPlay(material)}
                    data-testid="material-side-play"
                  >
                    <Play />
                  </Button>
                </Hint>
              ) : null}
              <RefPicker
                title={copy.pickerTitle(Boolean(material.ref), material.what)}
                disabled={disabled}
                trigger={
                  <Button variant="ghost" size="xs">
                    <Link2 />
                    {material.ref ? copy.changeShort : copy.linkShort}
                  </Button>
                }
                onPick={(picked) => change(material.id, relinked(materialRefOf(picked)), copy.link)}
              />
            </div>
            <SegmentLines material={material} />
          </li>
        ))}
      </ul>
      <form
        className="flex gap-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          add()
        }}
      >
        <Input
          size="sm"
          value={what}
          disabled={disabled}
          placeholder={copy.toShoot}
          aria-label={copy.toShoot}
          onChange={(event) => setWhat(event.target.value)}
          data-testid="material-what"
        />
        <Button type="submit" variant="outline" size="sm" disabled={disabled || !what.trim()}>
          {copy.addShort}
        </Button>
      </form>
    </>,
  )
}
