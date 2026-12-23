import {
  EditDoc,
  type EditLayer,
  EditLayer as EditLayerSchema,
  editProblem,
  layerEnd,
  splitLayer,
} from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import { z } from 'zod'
import { editText } from '../agent-text/edit.ts'

const say = () => agentCopy(editText)
const Id = z.string().min(1).max(32)

export const EditOp = z.discriminatedUnion('op', [
  z.object({ op: z.literal('put'), layer: z.looseObject({ id: Id }), above: Id.nullable().optional() }).strict(),
  z
    .object({ op: z.literal('remove'), id: Id.optional(), ids: z.array(Id).min(1).optional() })
    .strict()
    .refine((op) => op.id ?? op.ids, { error: () => say().removeWhich }),
  z.object({ op: z.literal('split'), id: Id, at: z.number().min(0), new_id: Id }).strict(),
  z.object({ op: z.literal('move'), id: Id, above: Id.nullable() }).strict(),
  z.object({ op: z.literal('shift'), from: z.number().min(0), by: z.number() }).strict(),
])
export type EditOp = z.infer<typeof EditOp>

const WRONG_SHOWN = 8

export class EditOpError extends Error {}

function findAt(layers: readonly EditLayer[], id: string) {
  const at = layers.findIndex((layer) => layer.id === id)
  if (at < 0) throw new EditOpError(say().noLayer(id))
  return at
}

function placed(layers: readonly EditLayer[], layer: EditLayer, above: string | null) {
  const rest = layers.filter(({ id }) => id !== layer.id)
  const at = above === null ? 0 : findAt(rest, above) + 1
  return [...rest.slice(0, at), layer, ...rest.slice(at)]
}

function put(layers: readonly EditLayer[], op: Extract<EditOp, { op: 'put' }>) {
  const known = layers.find(({ id }) => id === op.layer.id)
  const { params, ...fields } = op.layer as Record<string, unknown> & { id: string }
  if (known && fields.kind !== undefined && fields.kind !== known.kind) throw new EditOpError(say().sameKind(known.id))
  const merged: Record<string, unknown> = { ...known, ...fields }
  if (params !== undefined || known?.kind === 'motion') {
    const before = known?.kind === 'motion' ? known.params : {}
    const next = { ...before, ...(params as Record<string, unknown> | undefined) }
    const controls = Array.isArray(merged.controls) ? (merged.controls as { key?: unknown }[]) : []
    const given = new Set(Object.keys((params as object | undefined) ?? {}))
    const keys = new Set(controls.map((control) => control?.key))
    merged.params = Object.fromEntries(Object.entries(next).filter(([key]) => given.has(key) || keys.has(key)))
  }
  const parsed = EditLayerSchema.safeParse(merged)
  if (!parsed.success) throw new EditOpError(say().badLayer(op.layer.id, editProblem(parsed.error, merged)))
  const layer = parsed.data
  if (op.above !== undefined) return placed(layers, layer, op.above)
  return known ? layers.map((old) => (old.id === layer.id ? layer : old)) : [...layers, layer]
}

function apply(layers: readonly EditLayer[], op: EditOp): EditLayer[] {
  switch (op.op) {
    case 'put':
      return put(layers, op)
    case 'remove': {
      const gone = [...(op.ids ?? []), ...(op.id ? [op.id] : [])]
      for (const id of gone) findAt(layers, id)
      return layers.filter(({ id }) => !gone.includes(id))
    }
    case 'split': {
      const at = findAt(layers, op.id)
      const layer = layers[at] as EditLayer
      if (layers.some(({ id }) => id === op.new_id)) throw new EditOpError(say().idTaken(op.new_id))
      const parts = splitLayer(layer, op.at, op.new_id)
      if (!parts) throw new EditOpError(say().splitOutside(op.id, layer.start, layerEnd(layer)))
      return [...layers.slice(0, at), ...parts, ...layers.slice(at + 1)]
    }
    case 'move':
      return placed(layers, layers[findAt(layers, op.id)] as EditLayer, op.above)
    default: {
      const moving = layers.filter(({ start }) => start >= op.from - 1e-3)
      if (moving.some(({ start }) => start + op.by < 0)) throw new EditOpError(say().beforeStart)
      return layers.map((layer) =>
        moving.includes(layer) ? { ...layer, start: Math.round((layer.start + op.by) * 1000) / 1000 } : layer,
      )
    }
  }
}

export function applyOps(doc: EditDoc, ops: readonly EditOp[]): EditDoc {
  const wrong: string[] = []
  const layers = ops.reduce((now, op, index) => {
    try {
      return apply(now, op)
    } catch (error) {
      if (!(error instanceof EditOpError)) throw error
      wrong.push(say().opAt(index + 1, error.message))
      return now
    }
  }, doc.layers)
  if (wrong.length) throw new EditOpError(say().nothingWritten(wrong.slice(0, WRONG_SHOWN), wrong.length))
  const next = { version: 1, layers }
  const parsed = EditDoc.safeParse(next)
  if (!parsed.success) throw new EditOpError(editProblem(parsed.error, next))
  return parsed.data
}
