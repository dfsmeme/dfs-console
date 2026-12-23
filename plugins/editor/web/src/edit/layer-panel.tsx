import {
  EDIT_CROP_MIN,
  EDIT_SPEED_MAX,
  EDIT_SPEED_MIN,
  EDIT_VOLUME_MAX,
  type EditBox,
  type EditCanvas,
  type EditControl,
  type EditLayer,
  type EditLayerOf,
  type EditValue,
  layerBox,
  layerEnd,
  motionParams,
} from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { Input } from '@dfs/ui/components/ui/input'
import { NumberField, NumberFieldGroup, NumberFieldInput } from '@dfs/ui/components/ui/number-field'
import { Slider } from '@dfs/ui/components/ui/slider'
import { Switch } from '@dfs/ui/components/ui/switch'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { useCopy } from '@dfs/ui/lib/language'
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, Trash2 } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
import { CompactSelect } from '@/components/compact-select'
import { Hint } from '@/components/hint'
import { SectionBody, SectionFrame, SectionHeader } from '@/components/section-frame'
import { SegmentedChoice } from '@/components/segmented-choice'
import { layersCopy } from '../copy/edit/layers'
import { duplicateLayer, removeLayer, restackLayer } from './layer-actions'
import { type Cut, cropOf, cutsOf, longestOf, movedTo, restacked, trimEnd, withSpeed } from './layers'
import type { Edit } from './use-edit'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-7 items-center gap-2 text-xs">
      <span className="w-20 shrink-0 text-muted-foreground">{label}</span>
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
    </div>
  )
}

function NumberInput({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
  testId,
}: {
  label: string
  value: number
  min?: number
  max?: number
  step?: number
  unit?: string
  onChange: (value: number) => void
  testId?: string
}) {
  return (
    <NumberField
      size="sm"
      className="min-w-0 flex-1"
      value={value}
      step={step}
      {...(min === undefined ? {} : { min })}
      {...(max === undefined || !Number.isFinite(max) ? {} : { max })}
      format={{ maximumFractionDigits: 3, useGrouping: false }}
      onValueChange={(next) => {
        if (next !== null && next !== value) onChange(next)
      }}
    >
      <NumberFieldGroup>
        <NumberFieldInput className="text-left" aria-label={label} data-testid={testId} />
        {unit ? <span className="self-center pr-2 text-muted-foreground text-xs">{unit}</span> : null}
      </NumberFieldGroup>
    </NumberField>
  )
}

function ColorInput({
  label,
  value,
  onChange,
  testId,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  testId?: string
}) {
  return (
    <>
      <input
        type="color"
        className="h-7 w-10 cursor-pointer rounded-md border border-input bg-background p-0.5"
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        data-testid={testId}
      />
      <span className="font-mono text-muted-foreground">{value}</span>
    </>
  )
}

function OptionalColor({
  label,
  value,
  fallback,
  onChange,
}: {
  label: string
  value: string | null
  fallback: string
  onChange: (value: string | null) => void
}) {
  return (
    <Row label={label}>
      <Switch
        aria-label={label}
        checked={value !== null}
        onCheckedChange={(checked) => onChange(checked ? fallback : null)}
      />
      {value === null ? null : <ColorInput label={label} value={value} onChange={onChange} />}
    </Row>
  )
}

function ControlInput({
  control,
  value,
  onChange,
}: {
  control: EditControl
  value: EditValue
  onChange: (value: EditValue) => void
}) {
  const testId = `param-${control.key}`
  switch (control.type) {
    case 'number':
      return (
        <div className="flex w-full flex-wrap items-center gap-2">
          <Slider
            className="min-w-0 flex-1 *:data-[slot=slider-control]:min-w-0"
            getAriaLabel={() => control.label}
            min={control.min}
            max={control.max}
            step={control.step}
            value={Number(value)}
            onValueChange={(next) => onChange(Array.isArray(next) ? (next[0] as number) : (next as number))}
          />
          <div className="w-20 shrink-0">
            <NumberInput
              label={control.label}
              value={Number(value)}
              min={control.min}
              max={control.max}
              step={control.step}
              onChange={onChange}
              testId={testId}
            />
          </div>
        </div>
      )
    case 'color':
      return <ColorInput label={control.label} value={String(value)} onChange={onChange} testId={testId} />
    case 'text':
      return (
        <Textarea
          size="sm"
          rows={2}
          aria-label={control.label}
          value={String(value)}
          onChange={(event) => onChange(event.target.value)}
          data-testid={testId}
        />
      )
    case 'toggle':
      return (
        <Switch aria-label={control.label} checked={value === true} onCheckedChange={onChange} data-testid={testId} />
      )
    default:
      return (
        <CompactSelect
          label={control.label}
          labelClassName="hidden"
          value={String(value)}
          options={control.options}
          onChange={onChange}
          testId={testId}
        />
      )
  }
}

function Section({ title, children, trail }: { title: string; children: ReactNode; trail?: ReactNode }) {
  return (
    <SectionFrame>
      <SectionHeader>
        <span className="flex-1 font-medium text-xs">{title}</span>
        {trail}
      </SectionHeader>
      <SectionBody className="flex flex-col gap-1.5">{children}</SectionBody>
    </SectionFrame>
  )
}

function IconAction({
  label,
  icon,
  disabled,
  onClick,
  testId,
}: {
  label: string
  icon: ReactNode
  disabled?: boolean
  onClick: () => void
  testId: string
}) {
  return (
    <Hint label={label}>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        data-testid={testId}
      >
        {icon}
      </Button>
    </Hint>
  )
}

export function LayerPanel({
  edit,
  canvas,
  filmSeconds,
  notes,
  lengthOf,
}: {
  edit: Edit
  canvas: EditCanvas
  filmSeconds: number
  notes: readonly string[]
  lengthOf: (src: string) => number | null
}) {
  const copy = useCopy(layersCopy)
  const { selected: layer, state } = edit
  if (!layer)
    return (
      <div className="flex flex-col gap-3 overflow-y-auto p-3">
        <p className="text-muted-foreground text-sm">{copy.none}</p>
        {state.phase === 'ready' && state.doc.layers.length ? (
          <Section title={copy.filmDuration}>
            <Row label={copy.duration}>
              <NumberInput
                key={filmSeconds}
                label={copy.filmDuration}
                value={filmSeconds}
                min={0.1}
                step={0.1}
                unit={copy.seconds}
                onChange={(seconds) => edit.store.setDuration(seconds)}
                testId="film-duration"
              />
            </Row>
            <p className="text-muted-foreground text-xs">{copy.filmDurationHint}</p>
          </Section>
        ) : null}
        {notes.length ? (
          <Section title={copy.leftToDo}>
            <ul className="flex list-disc flex-col gap-1 pl-4 text-xs" data-testid="rough-notes">
              {notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </Section>
        ) : null}
      </div>
    )
  const patch = (fields: object, field: string) =>
    edit.update({ ...layer, ...fields } as EditLayer, `${layer.id}:${field}`)
  const put = (next: EditLayer, field: string) => edit.update(next, `${layer.id}:${field}`)
  const length = 'src' in layer ? lengthOf(layer.src) : null
  return (
    <div
      key={layer.id}
      className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3"
      data-testid="layer-panel"
      data-layer={layer.id}
    >
      <Fragment key={state.epoch}>
        <div className="flex items-center gap-1">
          <Input
            size="sm"
            className="min-w-0 flex-1"
            aria-label={copy.name}
            placeholder={copy.kinds[layer.kind]}
            value={layer.name}
            maxLength={120}
            onChange={(event) => patch({ name: event.target.value }, 'name')}
            data-testid="layer-name"
          />
          {layer.kind === 'audio' ? null : (
            <>
              <IconAction
                label={copy.raise}
                icon={<ArrowUp />}
                disabled={!restacked(state.doc, layer.id, 1)}
                onClick={() => restackLayer(edit, layer, 1)}
                testId="layer-raise"
              />
              <IconAction
                label={copy.lower}
                icon={<ArrowDown />}
                disabled={!restacked(state.doc, layer.id, -1)}
                onClick={() => restackLayer(edit, layer, -1)}
                testId="layer-lower"
              />
            </>
          )}
          <IconAction
            label={layer.hidden ? copy.show : copy.hide}
            icon={layer.hidden ? <EyeOff /> : <Eye />}
            onClick={() => edit.update({ ...layer, hidden: !layer.hidden })}
            testId="layer-hide"
          />
          <IconAction
            label={copy.duplicate}
            icon={<Copy />}
            onClick={() => duplicateLayer(edit, layer)}
            testId="layer-duplicate"
          />
          <IconAction
            label={copy.remove}
            icon={<Trash2 />}
            onClick={() => removeLayer(edit, layer)}
            testId="layer-remove"
          />
        </div>
        {layer.kind === 'motion' ? <MotionParams layer={layer} patch={patch} /> : null}
        {layer.kind === 'text' ? <TextFields layer={layer} patch={patch} /> : null}
        <Section title={copy.time}>
          <Row label={copy.start}>
            <NumberInput
              label={copy.start}
              value={layer.start}
              min={0}
              step={0.1}
              unit={copy.seconds}
              onChange={(start) => put(movedTo(layer, start), 'start')}
              testId="layer-start"
            />
          </Row>
          <Row label={copy.duration}>
            <NumberInput
              label={copy.duration}
              value={layer.duration}
              min={0.1}
              max={longestOf(layer, length)}
              step={0.1}
              unit={copy.seconds}
              onChange={(duration) => put(trimEnd(layer, layer.start + duration, length), 'duration')}
              testId="layer-duration"
            />
          </Row>
          <Row label={copy.end}>
            <span className="tabular-nums" data-testid="layer-end">
              {layerEnd(layer)} {copy.seconds}
            </span>
          </Row>
          {'from' in layer ? (
            <Row label={copy.from}>
              <NumberInput
                label={copy.from}
                value={layer.from}
                min={0}
                max={length === null ? undefined : Math.max(0, length - layer.duration * layer.speed)}
                step={0.1}
                unit={copy.seconds}
                onChange={(from) => patch({ from }, 'from')}
                testId="layer-from"
              />
            </Row>
          ) : null}
          {'speed' in layer ? (
            <Row label={copy.speed}>
              <NumberInput
                label={copy.speed}
                value={layer.speed}
                min={EDIT_SPEED_MIN}
                max={EDIT_SPEED_MAX}
                step={0.05}
                unit="×"
                onChange={(speed) => put(withSpeed(layer, speed), 'speed')}
                testId="layer-speed"
              />
            </Row>
          ) : null}
          <Row label={copy.fadeIn}>
            <NumberInput
              label={copy.fadeIn}
              value={layer.fadeIn}
              min={0}
              max={30}
              step={0.1}
              unit={copy.seconds}
              onChange={(fadeIn) => patch({ fadeIn }, 'fadeIn')}
              testId="layer-fade-in"
            />
          </Row>
          <Row label={copy.fadeOut}>
            <NumberInput
              label={copy.fadeOut}
              value={layer.fadeOut}
              min={0}
              max={30}
              step={0.1}
              unit={copy.seconds}
              onChange={(fadeOut) => patch({ fadeOut }, 'fadeOut')}
              testId="layer-fade-out"
            />
          </Row>
        </Section>
        {'volume' in layer ? (
          <Section title={copy.sound}>
            <Row label={copy.volume}>
              <Slider
                className="min-w-0 flex-1 *:data-[slot=slider-control]:min-w-0"
                getAriaLabel={() => copy.volume}
                min={0}
                max={EDIT_VOLUME_MAX * 100}
                step={5}
                value={Math.round(layer.volume * 100)}
                onValueChange={(next) =>
                  patch({ volume: (Array.isArray(next) ? (next[0] as number) : (next as number)) / 100 }, 'volume')
                }
              />
              <span className="w-10 text-right tabular-nums" data-testid="layer-volume">
                {Math.round(layer.volume * 100)}%
              </span>
            </Row>
          </Section>
        ) : null}
        {'crop' in layer ? <CropFields layer={layer} patch={patch} /> : null}
        {layer.kind === 'audio' ? null : <PlaceFields layer={layer} canvas={canvas} patch={patch} />}
      </Fragment>
    </div>
  )
}

type Patch = (fields: object, field: string) => void

function MotionParams({ layer, patch }: { layer: EditLayerOf<'motion'>; patch: Patch }) {
  const copy = useCopy(layersCopy)
  const values = motionParams(layer)
  return (
    <Section title={copy.params}>
      {layer.controls.length ? (
        layer.controls.map((control) => (
          <Row key={control.key} label={control.label}>
            <ControlInput
              control={control}
              value={values[control.key] ?? control.default}
              onChange={(value) => patch({ params: { ...layer.params, [control.key]: value } }, `param:${control.key}`)}
            />
          </Row>
        ))
      ) : (
        <p className="text-muted-foreground text-xs">{copy.noParams}</p>
      )}
    </Section>
  )
}

function TextFields({ layer, patch }: { layer: EditLayerOf<'text'>; patch: Patch }) {
  const copy = useCopy(layersCopy)
  return (
    <Section title={copy.text}>
      <Textarea
        size="sm"
        rows={2}
        aria-label={copy.text}
        defaultValue={layer.text}
        key={`${layer.id}-text`}
        onChange={(event) => patch({ text: event.target.value }, 'text')}
        data-testid="layer-text"
      />
      <Row label={copy.size}>
        <NumberInput
          label={copy.size}
          value={layer.size}
          min={8}
          max={1000}
          onChange={(size) => patch({ size }, 'size')}
          testId="layer-size"
        />
      </Row>
      <Row label={copy.color}>
        <ColorInput label={copy.color} value={layer.color} onChange={(color) => patch({ color }, 'color')} />
      </Row>
      <Row label={copy.bold}>
        <Switch aria-label={copy.bold} checked={layer.bold} onCheckedChange={(bold) => patch({ bold }, 'bold')} />
      </Row>
      <Row label={copy.align}>
        <SegmentedChoice
          label={copy.align}
          value={layer.align}
          options={[
            { value: 'left', label: copy.left },
            { value: 'center', label: copy.center },
            { value: 'right', label: copy.right },
          ]}
          onChange={(align) => patch({ align }, 'align')}
        />
      </Row>
      <OptionalColor
        label={copy.outline}
        value={layer.outline}
        fallback="#000000"
        onChange={(outline) => patch({ outline }, 'outline')}
      />
      <OptionalColor
        label={copy.background}
        value={layer.background}
        fallback="#000000"
        onChange={(background) => patch({ background }, 'background')}
      />
    </Section>
  )
}

const CUTS = ['left', 'top', 'right', 'bottom'] as const
const LEAST_PERCENT = EDIT_CROP_MIN * 100

function CropFields({ layer, patch }: { layer: EditLayerOf<'video'> | EditLayerOf<'image'>; patch: Patch }) {
  const copy = useCopy(layersCopy)
  const labels = { left: copy.cropLeft, top: copy.cropTop, right: copy.cropRight, bottom: copy.cropBottom }
  const cuts = cutsOf(layer.crop)
  const change = (side: Cut, percent: number) => patch({ crop: cropOf({ ...cuts, [side]: percent }) }, `crop:${side}`)
  const across = { left: cuts.right, right: cuts.left, top: cuts.bottom, bottom: cuts.top }
  return (
    <Section
      title={copy.crop}
      trail={
        layer.crop ? (
          <Button variant="ghost" size="xs" onClick={() => patch({ crop: null }, 'uncrop')} data-testid="layer-uncrop">
            {copy.cropReset}
          </Button>
        ) : null
      }
    >
      {CUTS.map((side) => (
        <Row key={side} label={labels[side]}>
          <Slider
            className="min-w-0 flex-1 *:data-[slot=slider-control]:min-w-0"
            getAriaLabel={() => labels[side]}
            min={0}
            max={100}
            step={0.5}
            value={cuts[side]}
            onValueChange={(next) => {
              const percent = Array.isArray(next) ? (next[0] as number) : (next as number)
              change(side, Math.min(percent, 100 - LEAST_PERCENT - across[side]))
            }}
          />
          <span className="w-12 text-right tabular-nums" data-testid={`layer-crop-${side}`}>
            {Math.round(cuts[side] * 10) / 10}%
          </span>
        </Row>
      ))}
    </Section>
  )
}

function PlaceFields({
  layer,
  canvas,
  patch,
}: {
  layer: Exclude<EditLayer, { kind: 'audio' }>
  canvas: EditCanvas
  patch: Patch
}) {
  const copy = useCopy(layersCopy)
  const box = layerBox(layer, canvas)
  const field = (key: keyof EditBox, min?: number) => (
    <NumberInput
      label={copy[key]}
      value={Math.round(box[key])}
      {...(min === undefined ? {} : { min })}
      onChange={(value) => patch({ box: { ...box, [key]: value } }, `box:${key}`)}
      testId={`layer-${key}`}
    />
  )
  return (
    <Section
      title={copy.place}
      trail={
        layer.box ? (
          <Button variant="ghost" size="xs" onClick={() => patch({ box: null }, 'full')} data-testid="layer-full">
            {copy.full}
          </Button>
        ) : null
      }
    >
      <Row label={copy.x}>{field('x')}</Row>
      <Row label={copy.y}>{field('y')}</Row>
      <Row label={copy.width}>{field('width', 1)}</Row>
      <Row label={copy.height}>{field('height', 1)}</Row>
      <Row label={copy.opacity}>
        <Slider
          className="min-w-0 flex-1 *:data-[slot=slider-control]:min-w-0"
          getAriaLabel={() => copy.opacity}
          min={0}
          max={100}
          value={Math.round(layer.opacity * 100)}
          onValueChange={(next) =>
            patch({ opacity: (Array.isArray(next) ? (next[0] as number) : (next as number)) / 100 }, 'opacity')
          }
        />
        <span className="w-10 text-right tabular-nums" data-testid="layer-opacity">
          {Math.round(layer.opacity * 100)}%
        </span>
      </Row>
      {'fit' in layer ? (
        <Row label={copy.fitLabel}>
          <SegmentedChoice
            label={copy.fitLabel}
            value={layer.fit}
            options={[
              { value: 'contain', label: copy.contain },
              { value: 'cover', label: copy.cover },
            ]}
            onChange={(fit) => patch({ fit }, 'fit')}
          />
        </Row>
      ) : null}
    </Section>
  )
}
