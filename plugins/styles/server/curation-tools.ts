import {
  audienceMeta,
  copyOf,
  createdMeta,
  STYLE_CURATION_AUDIENCE,
  STYLE_SECTION_LIMIT,
  STYLES_PLUGIN_ID,
} from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import {
  CAPTION_LIMIT,
  CURATION_EDITS_LIMIT,
  CURATION_REASON_LIMIT,
  CURATION_WRITE_BYTES_LIMIT,
  type CurationEntry,
  type DraftDetail,
  type ExampleEdit,
  type FileKind,
  type MaterialChanges,
  RESTORED_BEFORE,
} from '../shared/api.ts'
import type { SectionInfo } from '../shared/sections.ts'
import { unifiedDiff } from '../shared/text-diff.ts'
import { curationToolsText } from './agent-text/curation-tools.ts'
import { readHead } from './blobs.ts'
import { toolTitlesCopy } from './copy/tool-titles.ts'
import {
  entryLabel,
  kindLabel,
  type PlainEntry,
  PROSE_ONLY_TECHNICAL,
  RESTORED_CHANGED,
  RESTORED_HELD,
} from './curation.ts'
import type { DraftSide, Drafts, DraftWrite } from './drafts.ts'
import { decodeText, extensionOf } from './files.ts'
import type { MaterialRecord } from './history.ts'
import { type Library, storedMaterial } from './library.ts'

const say = () => agentCopy(curationToolsText)

export const GET_CURATION = 'get_curation'
export const WRITE_MATERIAL = 'write_material'
export const REMOVE_MATERIAL = 'remove_material'
export const UPDATE_DRAFT = 'update_draft'
export const FINISH_CURATION = 'finish_curation'
export const CURATION_TOOLS = [GET_CURATION, WRITE_MATERIAL, REMOVE_MATERIAL, UPDATE_DRAFT, FINISH_CURATION]

export const IMPORT_NOTE = (): string => say().k49
export const DIFF_CHARS = 12000
const TOP_LIMIT = 200

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const WRITES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }

export interface CurationDeps {
  library: Library
  drafts: Drafts
}

function object(properties: Record<string, object>, required: string[] = []) {
  return { type: 'object' as const, properties, required, additionalProperties: false }
}

const ID = () => ({ type: 'string', description: say().k48 })
const REASON = () => ({
  type: 'string',
  maxLength: CURATION_REASON_LIMIT,
  description: say().k47,
})

export function curationTools(): Tool[] {
  return curationToolList().map((tool) => ({ ...tool, _meta: audienceMeta(STYLE_CURATION_AUDIENCE) }))
}

function curationToolList(): Tool[] {
  return [
    {
      name: GET_CURATION,
      title: copyOf(toolTitlesCopy).viewCuration,
      description: say().k46(IMPORT_NOTE()),
      inputSchema: object(
        {
          id: ID(),
          path: { type: 'string', description: say().k45 },
          against: { type: 'string', enum: ['original', 'previous'], description: say().k44 },
          page: { type: 'integer', minimum: 1, description: say().k43 },
        },
        ['id'],
      ),
      annotations: { title: copyOf(toolTitlesCopy).viewCuration, ...READ_ONLY },
    },
    {
      name: WRITE_MATERIAL,
      title: copyOf(toolTitlesCopy).writeMaterialFile,
      description: say().k42(CURATION_EDITS_LIMIT, PROSE_ONLY_TECHNICAL(), CURATION_WRITE_BYTES_LIMIT / 1_000_000),
      inputSchema: object(
        {
          id: ID(),
          path: { type: 'string', description: say().k41 },
          text: { type: 'string', description: say().k40 },
          edits: {
            type: 'array',
            maxItems: CURATION_EDITS_LIMIT,
            items: object({ find: { type: 'string' }, replace: { type: 'string' } }, ['find', 'replace']),
          },
          from: { type: 'string', description: say().k39 },
          reason: REASON(),
        },
        ['id', 'path', 'reason'],
      ),
      annotations: { title: copyOf(toolTitlesCopy).writeMaterialFile, ...WRITES },
    },
    {
      name: REMOVE_MATERIAL,
      title: copyOf(toolTitlesCopy).removeFromMaterials,
      description: say().k38,
      inputSchema: object({ id: ID(), path: { type: 'string', description: say().k37 }, reason: REASON() }, [
        'id',
        'path',
        'reason',
      ]),
      annotations: { title: copyOf(toolTitlesCopy).removeFromMaterials, ...WRITES },
    },
    {
      name: UPDATE_DRAFT,
      title: copyOf(toolTitlesCopy).writeCuratingStyle,
      description: say().k36(STYLE_SECTION_LIMIT, CAPTION_LIMIT),
      inputSchema: object(
        {
          id: ID(),
          name: { type: 'string', description: say().k35 },
          usage: {
            type: 'object',
            additionalProperties: { type: 'string', maxLength: STYLE_SECTION_LIMIT },
            description: say().k34,
          },
          examples: {
            type: 'array',
            items: object(
              {
                id: { type: 'string' },
                caption: { type: 'string', description: say().k33 },
                section: { type: 'string', description: say().k32 },
              },
              ['id'],
            ),
          },
          cover: { type: ['string', 'null'], description: say().k31 },
        },
        ['id'],
      ),
      annotations: { title: copyOf(toolTitlesCopy).writeCuratingStyle, ...WRITES },
    },
    {
      name: FINISH_CURATION,
      title: copyOf(toolTitlesCopy).finishCuration,
      description: say().k30,
      inputSchema: object(
        {
          id: ID(),
          dropped: {
            type: 'array',
            items: object({ path: { type: 'string' }, why: { type: 'string', maxLength: CURATION_REASON_LIMIT } }, [
              'path',
              'why',
            ]),
          },
        },
        ['id'],
      ),
      annotations: { title: copyOf(toolTitlesCopy).finishCuration, ...WRITES },
    },
  ]
}

function errorResult(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

function json(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] }
}

function topEntries(files: readonly { path: string }[]) {
  const counts = new Map<string, number>()
  for (const file of files) {
    const top = file.path.includes('/') ? `${file.path.slice(0, file.path.indexOf('/'))}/` : file.path
    counts.set(top, (counts.get(top) ?? 0) + 1)
  }
  return [...counts].slice(0, TOP_LIMIT).map(([path, files]) => (path.endsWith('/') ? { path, files } : { path }))
}

function entryBrief(entry: Pick<PlainEntry, 'kind' | 'path' | 'original' | 'reason'> & Partial<CurationEntry>) {
  return {
    ...(entry.id ? { id: entry.id } : {}),
    what: kindLabel(entry.kind),
    file: entryLabel(entry),
    reason: entry.reason || null,
    ...(entry.carry ? { carry: entry.carry === 'kept' ? say().k29 : say().k28 } : {}),
    ...(entry.restored ? { restored: RESTORED_BEFORE() } : {}),
  }
}

function changeList(changes: MaterialChanges | null) {
  if (!changes) return null
  return {
    added: changes.added.map((file) => file.path),
    removed: changes.removed.map((file) => file.path),
    changed: changes.changed.map((file) => file.path),
  }
}

function draftSummary(deps: CurationDeps, draft: DraftDetail, sections: readonly SectionInfo[]) {
  const usage = deps.drafts.sections(draft.id) ?? {}
  const examples = deps.drafts.examples(draft.id) ?? []
  const unexplained = draft.record.entries.filter((entry) => !entry.reason.trim()).map(entryLabel)
  const originals = deps.drafts.files(draft.id, 'originals')
  return {
    id: draft.id,
    curating: true,
    kind: draft.kind === 'import' ? say().k27 : say().k26,
    ...(draft.base === null ? {} : { base: draft.base }),
    name: draft.name,
    source: draft.source,
    cover: draft.cover,
    originals: { ...draft.originals, top: topEntries(originals) },
    materials: { ...draft.materials, top: topEntries(deps.drafts.files(draft.id, 'materials')) },
    entries: draft.record.entries.map(entryBrief),
    ...(unexplained.length ? { unexplained } : {}),
    ...(draft.originalsChange ? { originalsChange: changeList(draft.originalsChange) } : {}),
    ...(draft.carried.length ? { carried: draft.carried.map((note) => ({ ...entryBrief(note), why: note.why })) } : {}),
    ...(draft.review.length ? { review: draft.review.map((note) => ({ ...entryBrief(note), why: note.why })) } : {}),
    ...(draft.restored.length
      ? {
          restored: draft.restored.map((file) => ({
            path: file.path,
            what: file.changed ? RESTORED_CHANGED() : RESTORED_HELD(),
          })),
        }
      : {}),
    sections: sections.map((section) => ({
      section: section.id,
      name: section.name,
      ...(section.summary ? { about: section.summary } : {}),
      chars: (usage[section.id] ?? '').length,
    })),
    examples: examples.map((example) => ({
      id: example.id,
      kind: example.kind,
      name: example.name,
      caption: example.caption,
      section: example.section,
    })),
    note: say().k25(IMPORT_NOTE()),
  }
}

function isText(file: { path: string; kind: FileKind }) {
  return file.kind === 'text' || file.kind === 'markdown' || extensionOf(file.path) === 'svg'
}

function textOf(library: Library, file: MaterialRecord) {
  return decodeText(readHead(library.blobs.file(file.blob), file.size)).text
}

function diffPage(path: string, before: string, after: string, labels: [string, string], page: number) {
  const diff = unifiedDiff(path, before, after, labels[0], labels[1])
  if (diff === null) return errorResult(say().k24)
  const pages = Math.max(1, Math.ceil(diff.length / DIFF_CHARS))
  if (page > pages) return errorResult(say().k23(pages))
  return {
    content: [
      { type: 'text' as const, text: JSON.stringify({ path, page, pages }) },
      { type: 'text' as const, text: diff.slice((page - 1) * DIFF_CHARS, page * DIFF_CHARS) },
    ],
  }
}

function sidesOf(deps: CurationDeps, id: string): Record<DraftSide, MaterialRecord[]> | null {
  if (deps.drafts.has(id))
    return { originals: deps.drafts.records(id, 'originals'), materials: deps.drafts.records(id, 'materials') }
  if (!deps.library.has(id)) return null
  return { originals: deps.library.originalRecords(id), materials: deps.library.materialRecords(id) }
}

function curationDiff(deps: CurationDeps, id: string, fields: Record<string, unknown>): CallToolResult {
  const path = typeof fields.path === 'string' ? fields.path.trim().replace(/^\/+/, '') : ''
  const page = Number.isInteger(fields.page) && (fields.page as number) > 0 ? (fields.page as number) : 1
  const sides = sidesOf(deps, id)
  if (!sides) return errorResult(say().k22(id))
  if (fields.against === 'previous') {
    const draft = deps.drafts.detail(id)
    if (draft?.kind !== 'package') return errorResult(say().k21)
    const before = deps.library.originalRecords(id).find((file) => file.path === path)
    const after = sides.originals.find((file) => file.path === path)
    if (!before || !after) return errorResult(say().k52(path, before ? say().k20 : after ? say().k19 : say().k18))
    if (!isText(before) || !isText(after)) return errorResult(say().k17(path))
    if (before.blob === after.blob) return json({ path, same: true })
    return diffPage(path, textOf(deps.library, before), textOf(deps.library, after), [say().k16, say().k15], page)
  }
  const record = deps.drafts.detail(id)?.record ?? deps.library.record(id)
  const entry = record.entries.find((item) => item.kind === 'edit' && (item.path === path || item.original === path))
  if (!entry?.path || !entry.original) return errorResult(say().k14(path))
  const original = sides.originals.find((file) => file.path === entry.original)
  const material = sides.materials.find((file) => file.path === entry.path)
  if (!original || !material) return errorResult(say().k13(path))
  if (!isText(original) || !isText(material)) return errorResult(say().k12(path))
  return diffPage(path, textOf(deps.library, original), textOf(deps.library, material), [say().k11, say().k10], page)
}

function written(result: DraftWrite): CallToolResult {
  if (!result.ok) return errorResult(result.error)
  const draft = result.detail
  const unexplained = draft.record.entries.filter((entry) => !entry.reason.trim()).map(entryLabel)
  return json({
    ok: true,
    ...(result.entry ? { entry: entryBrief(result.entry) } : {}),
    ...(result.note ? { note: result.note } : {}),
    materials: draft.materials,
    entries: draft.record.entries.length,
    ...(unexplained.length ? { unexplained } : {}),
  })
}

export async function callCurationTool(
  deps: CurationDeps,
  name: string,
  fields: Record<string, unknown>,
  sections: () => Promise<SectionInfo[]>,
): Promise<CallToolResult> {
  const id = typeof fields.id === 'string' ? fields.id.trim() : ''
  if (name === GET_CURATION) {
    if (typeof fields.path === 'string' && fields.path.trim()) return curationDiff(deps, id, fields)
    const draft = deps.drafts.detail(id)
    if (draft) return json(draftSummary(deps, draft, await sections()))
    const style = deps.library.detail(id)
    if (!style) return errorResult(say().k9(id))
    const record = deps.library.record(id)
    const mentions = new Map(deps.library.mentions(id, record).map((item) => [item.entry, item.sections]))
    return json({
      id,
      name: style.name,
      version: style.version,
      curating: false,
      originals: style.originals,
      entries: record.entries.map((entry) => ({
        ...entryBrief(entry),
        ...(mentions.has(entry.id) ? { namedIn: mentions.get(entry.id) } : {}),
      })),
      ...(record.dropped.length
        ? { dropped: record.dropped.map((item) => ({ ...entryBrief(item), why: item.why })) }
        : {}),
      ...(record.base === null ? {} : { base: record.base }),
      ...(record.restored.length ? { restored: record.restored.map((file) => file.path) } : {}),
    })
  }
  if (!deps.drafts.has(id)) {
    const style = deps.library.detail(id)
    if (!style) return errorResult(say().k8(id))
    return errorResult(say().k7(style.name))
  }
  if (name === WRITE_MATERIAL) {
    const edits = fields.edits
    return written(
      deps.drafts.write(id, {
        path: typeof fields.path === 'string' ? fields.path : '',
        ...(typeof fields.text === 'string' ? { text: fields.text } : {}),
        ...(edits === undefined ? {} : { edits: edits as { find: string; replace: string }[] }),
        ...(typeof fields.from === 'string' && fields.from.trim() ? { from: fields.from.trim() } : {}),
        reason: typeof fields.reason === 'string' ? fields.reason : '',
      }),
    )
  }
  if (name === REMOVE_MATERIAL)
    return written(
      deps.drafts.remove(id, {
        path: typeof fields.path === 'string' ? fields.path : '',
        reason: typeof fields.reason === 'string' ? fields.reason : '',
      }),
    )
  if (name === UPDATE_DRAFT) {
    if (fields.brand !== undefined) return errorResult(say().k6)
    const known = new Set((await sections()).map((section) => section.id))
    const usage = fields.usage && typeof fields.usage === 'object' ? (fields.usage as Record<string, unknown>) : null
    for (const [key, value] of Object.entries(usage ?? {})) {
      if (!known.has(key)) return errorResult(say().k51(key, [...known].join(say().k5)))
      if (typeof value !== 'string') return errorResult(say().k4(key))
    }
    const examples = Array.isArray(fields.examples) ? (fields.examples as Record<string, unknown>[]) : null
    const edits = examples?.map((edit): Pick<ExampleEdit, 'id'> & Partial<ExampleEdit> => {
      const section = typeof edit.section === 'string' ? edit.section.trim() || null : undefined
      return {
        id: String(edit.id ?? ''),
        ...(typeof edit.caption === 'string' ? { caption: edit.caption } : {}),
        ...(section === undefined ? {} : { section }),
      }
    })
    for (const edit of edits ?? [])
      if (edit.section && !known.has(edit.section))
        return errorResult(say().k50(edit.id, edit.section, [...known].join(say().k3)))
    const cover = fields.cover === null ? null : typeof fields.cover === 'string' ? fields.cover : undefined
    const change = {
      ...(typeof fields.name === 'string' ? { name: fields.name } : {}),
      ...(usage ? { sections: usage as Record<string, string> } : {}),
      ...(edits ? { examples: edits } : {}),
      ...(cover === undefined ? {} : { cover }),
    }
    if (!Object.keys(change).length) return errorResult(say().k2)
    const result = await deps.drafts.update(id, change)
    if (!result.ok) return errorResult(result.error)
    return json({ ok: true, name: result.detail.name, usage: result.detail.usage, cover: result.detail.cover })
  }
  if (name === FINISH_CURATION) {
    const dropped = Array.isArray(fields.dropped)
      ? (fields.dropped as Record<string, unknown>[]).flatMap((item) =>
          typeof item.path === 'string' && typeof item.why === 'string' ? [{ path: item.path, why: item.why }] : [],
        )
      : []
    const finished = deps.drafts.finish(id, dropped)
    if (!finished.ok) return errorResult(finished.error)
    const { style, record, merged } = finished
    const body = json({
      ok: true,
      id: style.id,
      name: style.name,
      version: style.version,
      entries: record.entries.length,
      ...(record.base === null
        ? {}
        : {
            kept: record.entries.filter((entry) => entry.carry === 'kept').length,
            added: record.entries.filter((entry) => entry.carry === 'new').length,
            dropped: record.dropped.length,
          }),
      ...(merged.length ? { merged, note: say().k1 } : {}),
    })
    return { ...body, _meta: createdMeta([{ window: STYLES_PLUGIN_ID, params: { style: style.id } }]) }
  }
  return errorResult(say().k0(name))
}

export function draftFile(deps: CurationDeps, id: string, side: DraftSide, path: string) {
  const file = deps.drafts.file(id, side, path)
  return file ? storedMaterial(file) : null
}
