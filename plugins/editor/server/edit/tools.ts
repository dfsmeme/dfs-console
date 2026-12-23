import { editEnd } from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { editText } from '../agent-text/edit.ts'
import { toolTitlesCopy } from '../copy/tool-titles.ts'
import { applyOps, EditOp, EditOpError } from './ops.ts'
import { type EditCaller, EditProblem, type EditService, type EditSnapshot } from './service.ts'
import type { SavedEdit } from './store.ts'

const say = () => agentCopy(editText)
const titles = () => agentCopy(toolTitlesCopy)

export const GET_EDIT = 'get_edit'
export const START_EDIT = 'start_edit'
export const EDIT_LAYERS = 'edit_layers'
export const EDIT_TOOL_NAMES: readonly string[] = [GET_EDIT, START_EDIT, EDIT_LAYERS]

const OPS_LIMIT = 200
const StartArguments = z.object({ captions: z.boolean().default(false) }).strict()
const LayersArguments = z
  .object({
    revision: z.string().min(1),
    ops: z.array(EditOp).max(OPS_LIMIT).default([]),
    duration: z.number().positive().optional(),
  })
  .strict()

const id = { type: 'string' }

function opSchema() {
  return {
    type: 'object',
    properties: {
      op: { type: 'string', enum: ['put', 'remove', 'split', 'move', 'shift'] },
      layer: { type: 'object', properties: { id }, required: ['id'], description: say().layer },
      above: { type: ['string', 'null'] },
      ids: { type: 'array', items: id },
      id,
      new_id: id,
      at: { type: 'number', minimum: 0 },
      from: { type: 'number', minimum: 0 },
      by: { type: 'number' },
    },
    required: ['op'],
    additionalProperties: false,
  }
}

export function editToolsList(): Tool[] {
  const { getEdit, startEdit, editLayers } = titles()
  const writing = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  return [
    {
      name: GET_EDIT,
      title: getEdit,
      description: say().getEdit,
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { ...writing, title: getEdit, readOnlyHint: true, idempotentHint: true },
    },
    {
      name: START_EDIT,
      title: startEdit,
      description: say().startEdit,
      inputSchema: {
        type: 'object',
        properties: { captions: { type: 'boolean', description: say().captions } },
        additionalProperties: false,
      },
      annotations: { ...writing, title: startEdit },
    },
    {
      name: EDIT_LAYERS,
      title: editLayers,
      description: say().editLayers,
      inputSchema: {
        type: 'object',
        properties: {
          revision: { type: 'string', description: say().revision },
          ops: { type: 'array', maxItems: OPS_LIMIT, items: opSchema(), description: say().ops },
          duration: { type: 'number', exclusiveMinimum: 0, description: say().duration },
        },
        required: ['revision'],
        additionalProperties: false,
      },
      annotations: { ...writing, title: editLayers, destructiveHint: true },
    },
  ]
}

const text = (value: string, isError = false): CallToolResult => ({
  content: [{ type: 'text', text: value }],
  ...(isError ? { isError } : {}),
})

function snapshotText({ doc, revision, video, place }: EditSnapshot) {
  const { width, height, fps, duration } = video
  const head = JSON.stringify({ revision, video: { width, height, fps, duration }, layersEnd: editEnd(doc) })
  const layers = doc.layers.length ? doc.layers.map((layer) => JSON.stringify(layer)).join('\n') : say().empty
  return [head, layers, ...(place.worktree ? [say().worktree(place.worktree)] : [])].join('\n')
}

function savedText(saved: Extract<SavedEdit, { ok: true }>, notes: readonly string[] = []) {
  return [
    say().saved(saved.doc.layers.length, saved.video.duration),
    `revision: ${saved.revision}`,
    ...(notes.length ? [say().left, ...notes.map((note) => `- ${note}`)] : []),
  ].join('\n')
}

function argumentsOf<T>(schema: z.ZodType<T>, args: unknown): T {
  const parsed = schema.safeParse(args ?? {})
  if (parsed.success) return parsed.data
  const [issue] = parsed.error.issues
  throw new EditProblem(say().badArguments(`${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`.trim()))
}

async function call(service: EditService, name: string, args: unknown, caller: EditCaller): Promise<CallToolResult> {
  if (name === GET_EDIT) return text(snapshotText(await service.read(caller.threadId)))
  if (name === START_EDIT) {
    const { saved, cut } = await service.start(argumentsOf(StartArguments, args).captions, caller)
    return saved.ok ? text(savedText(saved, cut.notes)) : text(saved.error, true)
  }
  const { revision, ops, duration } = argumentsOf(LayersArguments, args)
  const now = await service.read(caller.threadId)
  const doc = now.revision === revision ? applyOps(now.doc, ops) : now.doc
  if (now.revision === revision) {
    const missing = await service.missing(doc, now.place)
    if (missing.length) return text(say().missing(missing.join(', ')), true)
  }
  const saved = await service.save({ revision, doc, duration: duration ?? null }, caller)
  return saved.ok ? text(savedText(saved)) : text(saved.error, true)
}

export async function callEditTool(service: EditService, name: string, args: unknown, caller: EditCaller) {
  try {
    return await call(service, name, args, caller)
  } catch (error) {
    if (error instanceof EditProblem || error instanceof EditOpError) return text(error.message, true)
    throw error
  }
}
