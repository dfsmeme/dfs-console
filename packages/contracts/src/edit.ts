import { z } from 'zod'
import { CONTRACTS_COPY } from './copy.ts'
import { copyOf } from './i18n.ts'

export const EDIT_FILE = 'edit.json'
export const EDIT_LAYERS_LIMIT = 500
export const EDIT_TEXT_LIMIT = 2000
export const EDIT_CONTROLS_LIMIT = 40
export const EDIT_SPEED_MIN = 0.1
export const EDIT_SPEED_MAX = 4
export const EDIT_VOLUME_MAX = 4
export const EDIT_LAYER_KINDS = ['video', 'image', 'audio', 'text', 'motion'] as const

const say = () => copyOf(CONTRACTS_COPY).edit
const thousandth = (value: number) => Math.round(value * 1000) / 1000
const Seconds = z
  .number()
  .min(0)
  .max(4 * 60 * 60)
  .transform(thousandth)
const Span = z
  .number()
  .min(0.01)
  .max(4 * 60 * 60)
  .transform(thousandth)
const Fade = z.number().min(0).max(30).transform(thousandth).default(0)
const Unit = z.number().min(0).max(1)
const Volume = z.number().min(0).max(EDIT_VOLUME_MAX)
const Speed = z.number().min(EDIT_SPEED_MIN).max(EDIT_SPEED_MAX).default(1)

export const EditColor = z.string().regex(/^#[0-9a-f]{6}$/i, { error: () => say().color })

function insideProject(text: string) {
  if (!text || text.length > 1000 || text.startsWith('/') || /[\\\p{Cc}?#]/u.test(text)) return false
  return !/^[a-z][a-z0-9+.-]*:/i.test(text) && text.split('/').every((part) => part && !part.startsWith('.'))
}

const ProjectFile = z.string().refine(insideProject, { error: () => say().file })

export const EditBox = z.object({
  x: z.number().min(-20000).max(20000),
  y: z.number().min(-20000).max(20000),
  width: z.number().min(1).max(20000),
  height: z.number().min(1).max(20000),
})
export type EditBox = z.infer<typeof EditBox>

const Share = z.number().min(0).max(1)
export const EDIT_CROP_MIN = 0.01
export const EditCrop = z
  .object({
    x: Share,
    y: Share,
    width: Share.min(EDIT_CROP_MIN),
    height: Share.min(EDIT_CROP_MIN),
  })
  .refine((crop) => crop.x + crop.width <= 1.0001 && crop.y + crop.height <= 1.0001, { error: () => say().crop })
export type EditCrop = z.infer<typeof EditCrop>

const ControlKey = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,39}$/, { error: () => say().controlKey })
const ControlBase = { key: ControlKey, label: z.string().trim().min(1).max(40) }

export const EditControl = z.discriminatedUnion('type', [
  z.object({
    ...ControlBase,
    type: z.literal('number'),
    min: z.number(),
    max: z.number(),
    step: z.number().positive().default(1),
    default: z.number(),
  }),
  z.object({ ...ControlBase, type: z.literal('color'), default: EditColor }),
  z.object({ ...ControlBase, type: z.literal('text'), default: z.string().max(EDIT_TEXT_LIMIT) }),
  z.object({ ...ControlBase, type: z.literal('toggle'), default: z.boolean() }),
  z.object({
    ...ControlBase,
    type: z.literal('choice'),
    options: z
      .array(z.object({ value: z.string().min(1).max(100), label: z.string().trim().min(1).max(40) }))
      .min(2)
      .max(20),
    default: z.string(),
  }),
])
export type EditControl = z.infer<typeof EditControl>
export type EditValue = string | number | boolean

export function controlAccepts(control: EditControl, value: unknown): value is EditValue {
  switch (control.type) {
    case 'number':
      return typeof value === 'number' && value >= control.min && value <= control.max
    case 'color':
      return EditColor.safeParse(value).success
    case 'text':
      return typeof value === 'string' && value.length <= EDIT_TEXT_LIMIT
    case 'toggle':
      return typeof value === 'boolean'
    default:
      return control.options.some((option) => option.value === value)
  }
}

export function motionParams(layer: { controls: readonly EditControl[]; params: Record<string, EditValue> }) {
  return Object.fromEntries(
    layer.controls.map((control) => [control.key, layer.params[control.key] ?? control.default]),
  ) as Record<string, EditValue>
}

const LayerBase = {
  id: z.string().regex(/^[A-Za-z0-9_-]{1,32}$/, { error: () => say().id }),
  name: z.string().trim().max(120).default(''),
  start: Seconds,
  duration: Span,
  hidden: z.boolean().default(false),
}
const Seen = { box: EditBox.nullable().default(null), opacity: Unit.default(1), fadeIn: Fade, fadeOut: Fade }
const Played = { src: ProjectFile, from: Seconds.default(0), speed: Speed }

export const EditVideoLayer = z.object({
  ...LayerBase,
  ...Seen,
  ...Played,
  kind: z.literal('video'),
  crop: EditCrop.nullable().default(null),
  fit: z.enum(['contain', 'cover']).default('contain'),
  volume: Volume.default(0),
})
export const EditImageLayer = z.object({
  ...LayerBase,
  ...Seen,
  kind: z.literal('image'),
  crop: EditCrop.nullable().default(null),
  src: ProjectFile,
  fit: z.enum(['contain', 'cover']).default('contain'),
})
export const EditAudioLayer = z.object({
  ...LayerBase,
  ...Played,
  kind: z.literal('audio'),
  volume: Volume.default(1),
  fadeIn: Fade,
  fadeOut: Fade,
})
export const EditTextLayer = z.object({
  ...LayerBase,
  ...Seen,
  kind: z.literal('text'),
  text: z.string().min(1).max(EDIT_TEXT_LIMIT),
  size: z.number().min(8).max(1000).default(64),
  color: EditColor.default('#ffffff'),
  bold: z.boolean().default(true),
  align: z.enum(['left', 'center', 'right']).default('center'),
  outline: EditColor.nullable().default(null),
  background: EditColor.nullable().default(null),
})
export const EditMotionLayer = z.object({
  ...LayerBase,
  ...Seen,
  kind: z.literal('motion'),
  module: ProjectFile.refine((file) => /\.m?js$/i.test(file), { error: () => say().module }),
  controls: z.array(EditControl).max(EDIT_CONTROLS_LIMIT).default([]),
  params: z.record(z.string(), z.union([z.string().max(EDIT_TEXT_LIMIT), z.number(), z.boolean()])).default({}),
})

export const EditLayer = z
  .discriminatedUnion('kind', [EditVideoLayer, EditImageLayer, EditAudioLayer, EditTextLayer, EditMotionLayer])
  .superRefine((layer, context) => {
    if (layer.kind !== 'motion') return
    const keys = new Set<string>()
    for (const control of layer.controls) {
      if (keys.has(control.key))
        context.addIssue({ code: 'custom', path: ['controls'], message: say().controlOnce(control.key) })
      keys.add(control.key)
      if (
        !controlAccepts(control, control.default) ||
        !controlAccepts(control, layer.params[control.key] ?? control.default)
      )
        context.addIssue({ code: 'custom', path: ['params', control.key], message: say().param(control.label) })
    }
    for (const key of Object.keys(layer.params))
      if (!keys.has(key)) context.addIssue({ code: 'custom', path: ['params', key], message: say().noControl(key) })
  })
export type EditLayer = z.infer<typeof EditLayer>
export type EditLayerInput = z.input<typeof EditLayer>
export type EditLayerKind = EditLayer['kind']
export type EditLayerOf<K extends EditLayerKind> = Extract<EditLayer, { kind: K }>

export const EditDoc = z.object({
  version: z.literal(1),
  layers: z
    .array(EditLayer)
    .max(EDIT_LAYERS_LIMIT)
    .refine((layers) => new Set(layers.map(({ id }) => id)).size === layers.length, { error: () => say().idOnce }),
})
export type EditDoc = z.infer<typeof EditDoc>

export const EMPTY_EDIT: EditDoc = { version: 1, layers: [] }

export type EditRead = { ok: true; doc: EditDoc } | { ok: false; error: string }

export function editProblem(error: z.ZodError, value?: unknown) {
  const [issue] = error.issues
  if (!issue) return say().broken
  const at = issue.path[0] === 'layers' && typeof issue.path[1] === 'number' ? issue.path[1] : null
  const layers = (value as { layers?: unknown } | null | undefined)?.layers
  const layer = at !== null && Array.isArray(layers) ? (layers[at] as { id?: unknown; name?: unknown } | null) : null
  const field = issue.path.slice(at === null ? 0 : 2).join('.')
  const where = at === null ? '' : say().layerAt(at + 1, String(layer?.name || layer?.id || ''))
  return say().problem(where, field, issue.message)
}

export function readEdit(text: string): EditRead {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    return { ok: false, error: say().notJson((error as Error).message) }
  }
  const parsed = EditDoc.safeParse(value)
  return parsed.success ? { ok: true, doc: parsed.data } : { ok: false, error: editProblem(parsed.error, value) }
}

export function editText(doc: EditDoc) {
  return `${JSON.stringify(doc, null, 2)}\n`
}

export const layerEnd = (layer: Pick<EditLayer, 'start' | 'duration'>) => thousandth(layer.start + layer.duration)

export function editEnd(doc: Pick<EditDoc, 'layers'>) {
  return doc.layers.reduce((end, layer) => (layer.hidden ? end : Math.max(end, layerEnd(layer))), 0)
}

export type SplitLayers = [EditLayer, EditLayer]

export function splitLayer(layer: EditLayer, at: number, id: string): SplitLayers | null {
  const left = thousandth(at - layer.start)
  const right = thousandth(layer.duration - left)
  if (left < 0.01 || right < 0.01) return null
  const first = { ...layer, duration: left, ...('fadeOut' in layer ? { fadeOut: 0 } : {}) } as EditLayer
  const rest = {
    ...layer,
    id,
    start: thousandth(at),
    duration: right,
    ...('fadeIn' in layer ? { fadeIn: 0 } : {}),
    ...('from' in layer ? { from: thousandth(layer.from + left * layer.speed) } : {}),
  } as EditLayer
  return [first, rest]
}

export function freeLayerId(taken: Iterable<string>, stem = 'l') {
  const used = new Set(taken)
  let at = 1
  while (used.has(`${stem}${at}`)) at += 1
  return `${stem}${at}`
}

export interface EditCanvas {
  width: number
  height: number
}

export function layerBox(layer: Exclude<EditLayer, { kind: 'audio' }>, { width, height }: EditCanvas): EditBox {
  if (layer.box) return layer.box
  if (layer.kind !== 'text') return { x: 0, y: 0, width, height }
  const part = (size: number, share: number) => Math.round(size * share)
  return { x: part(width, 0.08), y: part(height, 0.7), width: part(width, 0.84), height: part(height, 0.16) }
}

export function editScene(doc: EditDoc, canvas: EditCanvas) {
  return doc.layers
    .filter((layer) => !layer.hidden)
    .map((layer) => {
      if (layer.kind === 'audio') return layer
      const shown = { ...layer, box: layerBox(layer, canvas) }
      return shown.kind === 'motion' ? { ...shown, params: motionParams(shown), controls: [] } : shown
    })
}
export type EditScene = ReturnType<typeof editScene>
