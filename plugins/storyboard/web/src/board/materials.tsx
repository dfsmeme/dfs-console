import { copyOf, segmentText } from '@dfs/contracts'
import { Link2, Play, Plus, TriangleAlert, Unlink, X } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Hint } from '@/components/hint'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { PanelView, RefState } from '../../../shared/api'
import { materialsCopy } from '../copy/board/materials'
import { useCopy } from '../lib/language'
import { AutoField } from './auto-field'
import { playMaterial } from './play-material'
import { playLabel, playRequest } from './play-request'
import { materialRefOf, pickedText, RefPicker } from './ref-picker'
import { Field } from './side'
import type { BoardWrite } from './use-board'

type Material = PanelView['materials'][number]

const bare = ({ id, what, ref, segment, doubt }: Material) => ({ id, what, ref, segment, doubt })

const relinked = (ref: Material['ref']) => ({ ref, segment: null, doubt: '' })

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
}: {
  panel: PanelView
  disabled: boolean
  write: BoardWrite
  onPlay?: (material: Material) => void
  wrap?: (add: ReactNode, body: ReactNode) => ReactNode
}) {
  const copy = useCopy(materialsCopy)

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
              <span className="min-w-0 flex-1">
                {material.state ? (
                  <RefLine state={material.state} />
                ) : (
                  <Badge variant="warning" size="sm">
                    {copy.notYet}
                  </Badge>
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
      {panel.usedRefs.length ? (
        <ul className="flex flex-col gap-1" data-testid="used-refs">
          {panel.usedRefs.map((state) => (
            <li key={state.ref} className="flex items-center gap-1">
              <span className="min-w-0 flex-1">
                <RefLine state={state} />
              </span>
              <RefPicker
                disabled={disabled}
                trigger={
                  <Button variant="ghost" size="xs">
                    {copy.changeShort}
                  </Button>
                }
                onPick={(picked) =>
                  void write(
                    [{ op: 'replace_ref', panel: panel.id, from: state.ref, to: pickedText(picked) }],
                    copy.changeInFrame,
                  )
                }
              />
            </li>
          ))}
        </ul>
      ) : null}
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
