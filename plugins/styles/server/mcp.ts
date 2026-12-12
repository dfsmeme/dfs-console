import { readFile } from 'node:fs/promises'
import {
  copyOf,
  createdMeta,
  defaultStyleTier,
  localized,
  PLUGIN_PROJECT_HEADER,
  pageViewLink,
  STYLE_LOOK,
  STYLE_NAME_LIMIT,
  STYLE_OVERVIEW,
  STYLE_SECTION_LIMIT,
  STYLE_TIERS,
  STYLES_PLUGIN_ID,
  type StyleTier,
  styleSummaryText,
  styleTierSegments,
  TURN_ID_HEADER,
  TURN_THREAD_HEADER,
} from '@dfs/contracts'
import { agentCopy, requestAgentLanguage, withAgentLanguage } from '@dfs/plugin-server/agent-language'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import {
  CallToolRequestSchema,
  type CallToolResult,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js'
import type { FileKind, MaterialFile, StagesResponse, StyleDetail, StyleExample, StyleResult } from '../shared/api.ts'
import { type SectionInfo, sectionList } from '../shared/sections.ts'
import { firstSentence } from '../shared/sentence.ts'
import { unifiedDiff } from '../shared/text-diff.ts'
import { AUTHOR_NAMES, describeVersion } from '../shared/versions.ts'
import { mcpText } from './agent-text/mcp.ts'
import { readHead } from './blobs.ts'
import { toolTitlesCopy } from './copy/tool-titles.ts'
import { CURATION_TOOLS, callCurationTool, curationTools, draftFile, IMPORT_NOTE } from './curation-tools.ts'
import type { Drafts } from './drafts.ts'
import { callEffectTool, EFFECT_TOOLS, type EffectToolDeps, effectTools } from './effects/tools.ts'
import { decodeText, extensionOf } from './files.ts'
import { BRAND_NOT_BOOLEAN, type Library, type StoredFile } from './library.ts'
import type { Media } from './media.ts'
import type { Origins } from './origins.ts'
import { COPY_BYTES_LIMIT, type CopyItem, copyIntoProject } from './project-files.ts'
import {
  LIST_STYLE_PROPOSALS,
  listStyleProposals,
  PROPOSE_STYLE_CHANGES,
  proposalTools,
  proposeStyleChanges,
} from './proposal-tools.ts'

const say = () => agentCopy(mcpText)

export const LIST_STYLES = 'list_styles'
export const GET_STYLE = 'get_style'
export const GET_USAGE = 'get_usage'
export const LIST_MATERIALS = 'list_materials'
export const READ_MATERIAL = 'read_material'
export const VIEW_EXAMPLE = 'view_example'
export const COPY_MATERIAL = 'copy_material'
export const CREATE_STYLE = 'create_style'
export const UPDATE_STYLE = 'update_style'
export const LIST_VERSIONS = 'list_versions'
export const COMPARE_VERSIONS = 'compare_versions'

export const PAGE_CHARS = 12000
export const LIST_LIMIT = 1000
export const LOOK_IMAGES_LIMIT = 8
export const SKILL_NOTE = (): string => say().k92
export const USAGE_EMPTY = (): string => say().k91(SKILL_NOTE())
export const LOOK_IMAGES_NOTE = (): string => say().k90
export const TIER_LEAD = () => say().tierLead
export const CHECK_NOTE = (): string => say().k89

export const MCP_INSTRUCTIONS = (): string => say().k88

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const WRITES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }

const ID = () => ({ type: 'string', description: say().k87 })
const NAME = () => ({ type: 'string', maxLength: STYLE_NAME_LIMIT, description: say().k86 })
const BRAND = () => ({ type: 'boolean', description: say().k85 })
const SECTION = () => ({
  type: 'string',
  description: say().k84(STYLE_OVERVIEW, STYLE_LOOK),
})
const PATH = () => ({ type: 'string', description: say().k83 })
const VERSION = () => ({
  type: 'integer',
  minimum: 1,
  description: say().k82,
})
const ORIGINALS = () => ({ type: 'boolean', description: say().k81 })
const DRAFT = () => ({
  type: 'boolean',
  description: say().k80,
})
export const CURATING_NOTE = (): string => say().k79

export function styleLink(id: string) {
  return pageViewLink(STYLES_PLUGIN_ID, { params: { style: id } })
}

function object(properties: Record<string, object>, required: string[] = []) {
  return { type: 'object' as const, properties, required, additionalProperties: false }
}

export function toolsFor(): Tool[] {
  return [
    {
      name: LIST_STYLES,
      title: copyOf(toolTitlesCopy).listStyles,
      description: say().k78,
      inputSchema: object({}),
      annotations: { title: copyOf(toolTitlesCopy).listStyles, ...READ_ONLY },
    },
    {
      name: GET_STYLE,
      title: copyOf(toolTitlesCopy).viewStyle,
      description: say().k77,
      inputSchema: object({ id: ID() }, ['id']),
      annotations: { title: copyOf(toolTitlesCopy).viewStyle, ...READ_ONLY },
    },
    {
      name: GET_USAGE,
      title: copyOf(toolTitlesCopy).readStyleUsage,
      description: say().k76,
      inputSchema: object({ id: ID(), section: SECTION() }, ['id']),
      annotations: { title: copyOf(toolTitlesCopy).readStyleUsage, ...READ_ONLY },
    },
    {
      name: LIST_MATERIALS,
      title: copyOf(toolTitlesCopy).listStyleMaterials,
      description: say().k75,
      inputSchema: object(
        {
          id: ID(),
          dir: { type: 'string', description: say().k74 },
          version: VERSION(),
          originals: ORIGINALS(),
          draft: DRAFT(),
        },
        ['id'],
      ),
      annotations: { title: copyOf(toolTitlesCopy).listStyleMaterials, ...READ_ONLY },
    },
    {
      name: READ_MATERIAL,
      title: copyOf(toolTitlesCopy).readStyleMaterials,
      description: say().k73(PAGE_CHARS),
      inputSchema: object(
        {
          id: ID(),
          path: PATH(),
          page: { type: 'integer', minimum: 1, description: say().k72 },
          version: VERSION(),
          originals: ORIGINALS(),
          draft: DRAFT(),
        },
        ['id', 'path'],
      ),
      annotations: { title: copyOf(toolTitlesCopy).readStyleMaterials, ...READ_ONLY },
    },
    {
      name: VIEW_EXAMPLE,
      title: copyOf(toolTitlesCopy).viewStyleExamples,
      description: say().k71,
      inputSchema: object({ id: ID(), example: { type: 'string', description: say().k70 } }, ['id', 'example']),
      annotations: { title: copyOf(toolTitlesCopy).viewStyleExamples, ...READ_ONLY },
    },
    {
      name: COPY_MATERIAL,
      title: copyOf(toolTitlesCopy).copyStyleMaterials,
      description: say().k69(COPY_BYTES_LIMIT / 1_000_000),
      inputSchema: object(
        {
          id: ID(),
          path: { type: 'string', description: say().k68 },
          to: { type: 'string', description: say().k67 },
          overwrite: { type: 'boolean', description: say().k66 },
          originals: ORIGINALS(),
          draft: DRAFT(),
        },
        ['id', 'path', 'to'],
      ),
      annotations: { title: copyOf(toolTitlesCopy).copyStyleMaterials, ...WRITES },
    },
    {
      name: CREATE_STYLE,
      title: copyOf(toolTitlesCopy).newStyle,
      description: say().k65,
      inputSchema: object(
        {
          name: NAME(),
          brand: BRAND(),
          look: { type: 'string', maxLength: STYLE_SECTION_LIMIT, description: say().k64 },
        },
        ['name'],
      ),
      annotations: { title: copyOf(toolTitlesCopy).newStyle, ...WRITES },
    },
    {
      name: UPDATE_STYLE,
      title: copyOf(toolTitlesCopy).editStyle,
      description: say().k63(STYLE_SECTION_LIMIT),
      inputSchema: object(
        {
          id: ID(),
          version: { type: 'integer', minimum: 1, description: say().k62 },
          name: NAME(),
          brand: BRAND(),
          usage: {
            type: 'object',
            additionalProperties: { type: 'string', maxLength: STYLE_SECTION_LIMIT },
            description: say().k61,
          },
          examples: {
            type: 'array',
            items: object(
              {
                id: { type: 'string' },
                caption: { type: 'string', description: say().k60 },
                section: { type: 'string', description: say().k59 },
              },
              ['id'],
            ),
          },
        },
        ['id', 'version'],
      ),
      annotations: { title: copyOf(toolTitlesCopy).editStyle, ...WRITES },
    },
    {
      name: LIST_VERSIONS,
      title: copyOf(toolTitlesCopy).listStyleVersions,
      description: say().k58,
      inputSchema: object({ id: ID() }, ['id']),
      annotations: { title: copyOf(toolTitlesCopy).listStyleVersions, ...READ_ONLY },
    },
    {
      name: COMPARE_VERSIONS,
      title: copyOf(toolTitlesCopy).compareStyleVersions,
      description: say().k57(PAGE_CHARS),
      inputSchema: object(
        {
          id: ID(),
          from: { type: 'integer', minimum: 1, description: say().k56 },
          to: { ...VERSION(), description: say().k55 },
          path: { type: 'string', description: say().k54 },
          page: { type: 'integer', minimum: 1, description: say().k53 },
        },
        ['id', 'from'],
      ),
      annotations: { title: copyOf(toolTitlesCopy).compareStyleVersions, ...READ_ONLY },
    },
    ...proposalTools(),
    ...curationTools(),
    ...effectTools(),
  ]
}

export interface McpDeps {
  library: Library
  drafts: Drafts
  media: Pick<Media, 'probe' | 'frames' | 'agentImage' | 'stillOfFile'>
  stages: { list: () => Promise<StagesResponse> }
  projects: { dirOf: (projectId: string) => Promise<string> }
  origins?: Origins | null
  effects?: EffectToolDeps | null
}

export interface CallContext {
  projectId: string | null
  threadId?: string | null
  turnId?: string | null
}

type Content = CallToolResult['content'][number]

function errorResult(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

function json(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] }
}

function text(value: string): Content {
  return { type: 'text', text: value }
}

function saved(result: StyleResult, created = false): CallToolResult {
  if (result.ok) {
    const { id, name, brand, version } = result.style
    const body = json({ ok: true, id, name, brand, version, link: styleLink(id) })
    return created ? { ...body, _meta: createdMeta([{ window: STYLES_PLUGIN_ID, params: { style: id } }]) } : body
  }
  if (result.reason === 'stale') {
    return errorResult(say().k52(result.error, result.current.version))
  }
  return errorResult(result.error)
}

function exampleBrief(example: StyleExample) {
  return {
    id: example.id,
    kind: example.kind,
    name: example.name,
    caption: example.caption,
    section: example.section,
    ...(example.counter ? { counter: true } : {}),
  }
}

function topEntries(paths: readonly string[]) {
  return [...new Set(paths.map((item) => (item.includes('/') ? `${item.slice(0, item.indexOf('/'))}/` : item)))]
}

function seconds(value: number | null) {
  return value === null ? null : Math.round(value * 10) / 10
}

async function sectionsOf(deps: McpDeps, style: StyleDetail) {
  const stages = await deps.stages.list()
  return sectionList(stages.stages, Object.keys(style.sections))
}

async function mediaContent(
  deps: McpDeps,
  file: StoredFile & { kind: FileKind },
  head: Record<string, unknown>,
): Promise<Content[]> {
  const probe = await deps.media.probe(file.hash)
  if (file.kind === 'image') {
    const image = await deps.media.agentImage(file.hash, file.type, file.size)
    if (!image) return [text(JSON.stringify({ ...head, problem: say().k51 }, null, 2))]
    return [
      text(JSON.stringify({ ...head, width: probe.width, height: probe.height }, null, 2)),
      { type: 'image', data: image.bytes.toString('base64'), mimeType: image.mimeType },
    ]
  }
  if (file.kind === 'audio') return [text(JSON.stringify({ ...head, duration: seconds(probe.duration) }, null, 2))]
  const frames = await deps.media.frames(file.hash)
  const summary = {
    ...head,
    duration: seconds(probe.duration),
    width: probe.width,
    height: probe.height,
    frames: frames.map((frame) => frame.at),
    note: frames.length ? say().k50 : say().k49,
  }
  const images = await Promise.all(
    frames.map(async (frame): Promise<Content[]> => {
      const bytes = await readFile(frame.file).catch(() => null)
      return bytes
        ? [text(say().k48(frame.at)), { type: 'image', data: bytes.toString('base64'), mimeType: 'image/jpeg' }]
        : []
    }),
  )
  return [text(JSON.stringify(summary, null, 2)), ...images.flat()]
}

function readTextPage(deps: McpDeps, file: StoredFile & { path: string; kind: FileKind }, page: number) {
  const bytes = readHead(deps.library.blobs.file(file.hash), file.size)
  const all = decodeText(bytes).text
  const pages = Math.max(1, Math.ceil(all.length / PAGE_CHARS))
  if (page > pages) return errorResult(say().k47(pages))
  const body = all.slice((page - 1) * PAGE_CHARS, page * PAGE_CHARS)
  const head = { path: file.path, kind: file.kind, size: file.size, page, pages }
  return { content: [text(JSON.stringify(head)), text(body)] }
}

interface FileSource {
  where: string
  list: () => MaterialFile[]
  get: (path: string) => (StoredFile & { path: string; kind: FileKind }) | null
}

function sourceOf(deps: McpDeps, id: string, fields: Record<string, unknown>, version: number | null) {
  const { library, drafts } = deps
  const originals = fields.originals === true
  const draft = fields.draft === true || (!library.has(id) && drafts.has(id))
  if (draft) {
    if (!drafts.has(id)) return say().k46(id)
    if (version !== null) return say().k45
    const side = originals ? 'originals' : 'materials'
    return {
      where: originals ? say().k44 : say().k43,
      list: () => drafts.files(id, side),
      get: (path: string) => draftFile(deps, id, side, path),
    } satisfies FileSource
  }
  if (originals)
    return {
      where: version === null ? say().k42 : say().k41(version),
      list: () => (version === null ? library.originals(id) : (library.versionOriginals(id, version) ?? [])),
      get: (path: string) =>
        version === null ? library.original(id, path) : library.versionOriginal(id, version, path),
    } satisfies FileSource
  return {
    where: version === null ? say().k40 : say().k39(version),
    list: () => (version === null ? library.materials(id) : (library.versionMaterials(id, version) ?? [])),
    get: (path: string) => (version === null ? library.material(id, path) : library.versionMaterial(id, version, path)),
  } satisfies FileSource
}

function listStyles(deps: McpDeps) {
  const { library, drafts } = deps
  const curating = new Set(drafts.briefs().map((draft) => draft.id))
  const styles = library.list().map((brief) => {
    const style = library.detail(brief.id)
    return {
      id: brief.id,
      name: brief.name,
      brand: brief.brand,
      look: firstSentence(styleSummaryText(brief.look)) || null,
      usage: Object.keys(style?.sections ?? {}),
      materials: style?.materials.files ?? 0,
      examples: style?.examples.length ?? 0,
      cover: brief.cover,
      ...(curating.has(brief.id) ? { curating: say().k38 } : {}),
      link: styleLink(brief.id),
    }
  })
  const imports = drafts
    .briefs('import')
    .map((draft) => ({ id: draft.id, name: draft.name, curating: CURATING_NOTE(), link: styleLink(draft.id) }))
  return json({ styles: [...styles, ...imports] })
}

export async function callTool(
  deps: McpDeps,
  name: string,
  args: unknown,
  context: CallContext,
): Promise<CallToolResult> {
  const fields = (args && typeof args === 'object' ? args : {}) as Record<string, unknown>
  const { library } = deps
  if (EFFECT_TOOLS.includes(name)) {
    if (!deps.effects) return errorResult(say().k37)
    return callEffectTool(deps.effects, name, fields, {
      projectId: context.projectId,
      threadId: context.threadId ?? null,
    })
  }
  if (name === LIST_STYLES) return listStyles(deps)
  if (name === LIST_STYLE_PROPOSALS) return listStyleProposals(library, fields)
  if (name === CREATE_STYLE) {
    return saved(library.create({ name: fields.name, brand: fields.brand, look: fields.look ?? '' }, 'assistant'), true)
  }
  const id = typeof fields.id === 'string' ? fields.id.trim() : ''
  if (CURATION_TOOLS.includes(name))
    return callCurationTool(deps, name, fields, async () => sectionList((await deps.stages.list()).stages, []))
  const style = library.detail(id)
  const reading = name === LIST_MATERIALS || name === READ_MATERIAL || name === COPY_MATERIAL
  const draft = style ? null : deps.drafts.detail(id)
  if (!style && !draft) return errorResult(say().k36(id))
  if (draft && name === GET_STYLE)
    return json({
      id,
      name: draft.name,
      curating: CURATING_NOTE(),
      link: styleLink(id),
      note: say().k35(IMPORT_NOTE()),
    })
  if (draft && !reading) return errorResult(say().k34(draft.name, CURATING_NOTE()))
  if (style && name === GET_STYLE) return getStyle(deps, style)
  if (style && name === GET_USAGE)
    return getUsage(deps, style, typeof fields.section === 'string' ? fields.section.trim() : null)
  const version = versionField(fields.version)
  if (version === 'bad') return errorResult(say().k33)
  if (version !== null && !library.version(id, version)) return errorResult(say().k32(version))
  if (reading) {
    const source = sourceOf(deps, id, fields, version)
    if (typeof source === 'string') return errorResult(source)
    if (name === LIST_MATERIALS) {
      const dir = typeof fields.dir === 'string' ? fields.dir.trim().replace(/^\/+|\/+$/g, '') : ''
      const files = source.list().filter((file) => !dir || file.path.startsWith(`${dir}/`))
      return json({
        id,
        ...(version === null ? {} : { version }),
        ...(fields.originals === true ? { originals: true } : {}),
        ...(draft || fields.draft === true ? { draft: true } : {}),
        total: files.length,
        files: files.slice(0, LIST_LIMIT),
        ...(files.length > LIST_LIMIT ? { note: say().k31(LIST_LIMIT) } : {}),
      })
    }
    if (name === READ_MATERIAL) return readMaterial(deps, source, fields)
    return copyMaterial(deps, source, fields, context)
  }
  if (!style) return errorResult(say().k30(id))
  if (name === VIEW_EXAMPLE) {
    const exampleId = typeof fields.example === 'string' ? fields.example.trim() : ''
    const example = library.example(id, exampleId)
    if (!example) return errorResult(say().k29(exampleId))
    return { content: await mediaContent(deps, example, { ...exampleBrief(example), size: example.size }) }
  }
  if (name === UPDATE_STYLE) return updateStyle(deps, style, fields)
  if (name === PROPOSE_STYLE_CHANGES) {
    const sections = new Set((await sectionsOf(deps, style)).map((section) => section.id))
    return proposeStyleChanges({ ...deps, origins: deps.origins ?? null }, style, sections, fields, {
      projectId: context.projectId,
      threadId: context.threadId ?? null,
      turnId: context.turnId ?? null,
    })
  }
  if (name === LIST_VERSIONS) return listVersions(deps, style)
  if (name === COMPARE_VERSIONS) return compareVersions(deps, style, fields)
  return errorResult(say().k28(name))
}

function versionField(value: unknown) {
  if (value === undefined || value === null) return null
  return Number.isInteger(value) && (value as number) > 0 ? (value as number) : 'bad'
}

function nameOf(sections: readonly SectionInfo[]) {
  const names = new Map(sections.map((section) => [section.id, localized(section.name)]))
  return (id: string) => names.get(id) ?? id
}

async function listVersions(deps: McpDeps, style: StyleDetail): Promise<CallToolResult> {
  const sectionName = nameOf(await sectionsOf(deps, style))
  return json({
    id: style.id,
    name: style.name,
    versions: (deps.library.history(style.id) ?? []).map((entry) => ({
      version: entry.version,
      at: new Date(entry.at).toISOString(),
      by: localized(AUTHOR_NAMES[entry.by]),
      what: describeVersion(entry, sectionName),
      ...(entry.version === style.version ? { latest: true } : {}),
    })),
  })
}

function fileList(files: readonly MaterialFile[]) {
  return files.slice(0, LIST_LIMIT).map((file) => ({ path: file.path, kind: file.kind, size: file.size }))
}

async function compareVersions(
  deps: McpDeps,
  style: StyleDetail,
  fields: Record<string, unknown>,
): Promise<CallToolResult> {
  const from = versionField(fields.from)
  const to = versionField(fields.to) ?? style.version
  if (from === null || from === 'bad' || to === 'bad') return errorResult(say().k27)
  const before = deps.library.version(style.id, from)
  const after = deps.library.version(style.id, to)
  if (!before || !after) return errorResult(say().k26(before ? to : from))
  const labels = [say().k25(from), say().k24(to)] as const
  const path = typeof fields.path === 'string' ? fields.path.trim().replace(/^\/+/, '') : ''
  if (path) {
    const old = deps.library.versionMaterial(style.id, from, path)
    const next = deps.library.versionMaterial(style.id, to, path)
    if (!old || !next) {
      const only = old ? labels[0] : next ? labels[1] : null
      return errorResult(only ? say().k23(path, only) : say().k22(path))
    }
    if (!isText(old) || !isText(next)) return errorResult(say().k21(path))
    if (old.hash === next.hash) return json({ path, from, to, same: true })
    const diff = unifiedDiff(path, textOf(deps, old), textOf(deps, next), labels[0], labels[1])
    if (diff === null) return errorResult(say().k20)
    const page = Number.isInteger(fields.page) && (fields.page as number) > 0 ? (fields.page as number) : 1
    const pages = Math.max(1, Math.ceil(diff.length / PAGE_CHARS))
    if (page > pages) return errorResult(say().k19(pages))
    return {
      content: [
        text(JSON.stringify({ path, from, to, page, pages })),
        text(diff.slice((page - 1) * PAGE_CHARS, page * PAGE_CHARS)),
      ],
    }
  }
  const sections = await sectionsOf(deps, style)
  const sectionName = nameOf(sections)
  const keys = [...new Set([...Object.keys(before.sections), ...Object.keys(after.sections)])]
  const usage = keys.flatMap((key) => {
    const old = before.sections[key] ?? ''
    const next = after.sections[key] ?? ''
    if (old === next) return []
    const diff = unifiedDiff(sectionName(key), old, next, labels[0], labels[1])
    return [{ section: key, name: sectionName(key), diff: diff ?? say().k18 }]
  })
  const oldExamples = new Map(before.examples.map((example) => [example.id, example]))
  const newExamples = new Map(after.examples.map((example) => [example.id, example]))
  const materials = deps.library.compare(style.id, from, to) ?? { added: [], removed: [], changed: [] }
  return json({
    id: style.id,
    from,
    to,
    ...(before.name === after.name ? {} : { name: { from: before.name, to: after.name } }),
    ...(before.brand === after.brand ? {} : { brand: { from: before.brand, to: after.brand } }),
    ...(before.cover === after.cover ? {} : { cover: { from: before.cover, to: after.cover } }),
    usage,
    examples: {
      added: after.examples.filter((example) => !oldExamples.has(example.id)).map(exampleBrief),
      removed: before.examples.filter((example) => !newExamples.has(example.id)).map(exampleBrief),
      changed: after.examples
        .filter((example) => {
          const old = oldExamples.get(example.id)
          return (
            old && (old.caption !== example.caption || old.section !== example.section || old.size !== example.size)
          )
        })
        .map(exampleBrief),
    },
    materials: {
      added: fileList(materials.added),
      removed: fileList(materials.removed),
      changed: fileList(materials.changed),
      ...(materials.changed.length
        ? {
            note: say().k17,
          }
        : {}),
    },
  })
}

function isText(file: { path: string; kind: FileKind }) {
  return file.kind === 'text' || file.kind === 'markdown' || extensionOf(file.path) === 'svg'
}

function textOf(deps: McpDeps, file: StoredFile) {
  return decodeText(readHead(deps.library.blobs.file(file.hash), file.size)).text
}

function staleOf(style: StyleDetail, sections: readonly SectionInfo[]) {
  const sectionName = nameOf(sections)
  return style.staleUsage.map((item) => ({
    section: item.section,
    name: sectionName(item.section),
    ...(item.files.length ? { goneFiles: item.files } : {}),
    ...(item.chapters.length ? { goneChapters: item.chapters } : {}),
  }))
}

function pendingOf(deps: McpDeps, style: StyleDetail) {
  const pending = deps.library.proposals({ styleId: style.id, status: 'pending' }).length
  return pending ? { pendingProposals: pending } : {}
}

async function getStyle(deps: McpDeps, style: StyleDetail): Promise<CallToolResult> {
  const sections = await sectionsOf(deps, style)
  const filled = Object.keys(style.sections).length > 0
  const body = {
    id: style.id,
    name: style.name,
    brand: style.brand,
    version: style.version,
    deleted: style.deleted,
    link: styleLink(style.id),
    ...(filled ? {} : { usageEmpty: USAGE_EMPTY() }),
    ...(style.materialsChange ? { materialsChanged: { ...style.materialsChange, note: CHECK_NOTE() } } : {}),
    ...(style.staleUsage.length ? { staleUsage: staleOf(style, sections) } : {}),
    ...pendingOf(deps, style),
    overview: style.sections[STYLE_OVERVIEW] ?? '',
    look: style.sections[STYLE_LOOK] ?? '',
    usage: sections.map((section) => ({
      section: section.id,
      name: section.name,
      chars: (style.sections[section.id] ?? '').length,
      ...(section.summary ? { about: section.summary } : {}),
      ...(section.pluginName ? { plugin: section.pluginName } : {}),
      ...(section.declared ? {} : { note: say().k16 }),
    })),
    examples: style.examples.map(exampleBrief),
    materials: {
      files: style.materials.files,
      bytes: style.materials.bytes,
      top: topEntries(deps.library.materials(style.id).map((file) => file.path)),
    },
  }
  const looks = style.examples
    .filter((example) => example.section === STYLE_LOOK && example.kind === 'image')
    .slice(0, LOOK_IMAGES_LIMIT)
  const images: Content[] = []
  for (const [index, item] of looks.entries()) {
    const stored = deps.library.example(style.id, item.id)
    const image = stored ? await deps.media.agentImage(stored.hash, stored.type, stored.size) : null
    if (!image) continue
    images.push(text(say().k15(index + 1, item.caption || item.name, item.id)))
    images.push({ type: 'image', data: image.bytes.toString('base64'), mimeType: image.mimeType })
  }
  const content = json(body).content
  return { content: images.length ? [...content, text(LOOK_IMAGES_NOTE()), ...images] : content }
}

function tiersOf(text: string, fallback: StyleTier) {
  const segments = styleTierSegments(text, fallback)
  return STYLE_TIERS.flatMap((tier) => {
    const body = segments[tier]
    return body ? [{ tier, text: `${TIER_LEAD()[tier]}\n${body}` }] : []
  })
}

async function getUsage(deps: McpDeps, style: StyleDetail, wanted: string | null): Promise<CallToolResult> {
  const sections = await sectionsOf(deps, style)
  const picked = wanted ? sections.filter((section) => section.id === wanted) : sections
  if (!picked.length) return errorResult(say().k96(wanted, sections.map((section) => section.id).join(say().k14)))
  const view = (section: SectionInfo) => {
    const stale = style.staleUsage.find((item) => item.section === section.id)
    return {
      section: section.id,
      name: localized(section.name),
      tiers: tiersOf(style.sections[section.id] ?? '', defaultStyleTier(section.id, style.brand)),
      ...(stale?.files.length ? { goneFiles: stale.files } : {}),
      ...(stale?.chapters.length ? { goneChapters: stale.chapters } : {}),
      examples: style.examples.filter((example) => example.section === section.id).map(exampleBrief),
    }
  }
  const overview = sections.find((section) => section.id === STYLE_OVERVIEW)
  const withOverview = wanted && wanted !== STYLE_OVERVIEW && overview && style.sections[STYLE_OVERVIEW]?.trim()
  return json({
    id: style.id,
    name: style.name,
    version: style.version,
    ...(Object.keys(style.sections).length ? {} : { usageEmpty: USAGE_EMPTY() }),
    ...(style.materialsChange ? { materialsChanged: { ...style.materialsChange, note: CHECK_NOTE() } } : {}),
    ...(withOverview ? { overview: view(overview) } : {}),
    sections: picked.map(view),
  })
}

async function readMaterial(deps: McpDeps, source: FileSource, fields: Record<string, unknown>) {
  const path = typeof fields.path === 'string' ? fields.path.trim().replace(/^\/+/, '') : ''
  const file = source.get(path)
  if (!file) {
    const inside = source.list().some((item) => item.path.startsWith(`${path.replace(/\/+$/, '')}/`))
    return errorResult(inside ? say().k13(path) : say().k12(source.where, path))
  }
  const page = Number.isInteger(fields.page) && (fields.page as number) > 0 ? (fields.page as number) : 1
  if (file.kind === 'text' || file.kind === 'markdown' || extensionOf(file.path) === 'svg')
    return readTextPage(deps, file, page)
  const head = { path: file.path, kind: file.kind, size: file.size }
  if (file.kind === 'image' || file.kind === 'video' || file.kind === 'audio')
    return { content: await mediaContent(deps, file, head) }
  return json({ ...head, note: say().k11 })
}

async function copyMaterial(
  deps: McpDeps,
  source: FileSource,
  fields: Record<string, unknown>,
  context: CallContext,
): Promise<CallToolResult> {
  if (!context.projectId) return errorResult(say().k10)
  const wanted = typeof fields.path === 'string' ? fields.path.trim().replace(/^\/+/, '') : ''
  const to = typeof fields.to === 'string' ? fields.to.trim().replace(/^\.\//, '') : ''
  const files = source.list()
  const exact = files.find((file) => file.path === wanted)
  const dir = wanted.replace(/\/+$/, '')
  const picked = exact ? [exact] : files.filter((file) => file.path.startsWith(`${dir}/`))
  if (!wanted || !picked.length) return errorResult(say().k9(source.where, wanted))
  const bytes = picked.reduce((sum, file) => sum + file.size, 0)
  if (bytes > COPY_BYTES_LIMIT) return errorResult(say().k8(COPY_BYTES_LIMIT / 1_000_000))
  const items: CopyItem[] = picked.map((file) => {
    const base = file.path.slice(file.path.lastIndexOf('/') + 1)
    const target = exact
      ? to.endsWith('/')
        ? `${to}${base}`
        : to
      : `${to.replace(/\/+$/, '')}/${file.path.slice(dir.length + 1)}`
    const stored = source.get(file.path)
    return { from: deps.library.blobs.file(stored?.hash ?? ''), to: target.replace(/^\/+/, ''), size: file.size }
  })
  let projectDir: string
  try {
    projectDir = await deps.projects.dirOf(context.projectId)
  } catch (error) {
    return errorResult(say().k7((error as Error).message))
  }
  try {
    const report = await copyIntoProject(projectDir, items, fields.overwrite === true)
    if (report.conflicts.length) return errorResult(say().k95(report.conflicts.join(say().k6)))
    return json({ ok: true, copied: report.copied, unchanged: report.same })
  } catch (error) {
    return errorResult(say().k5((error as Error).message))
  }
}

async function updateStyle(deps: McpDeps, style: StyleDetail, fields: Record<string, unknown>) {
  if (fields.brand !== undefined && typeof fields.brand !== 'boolean') return errorResult(BRAND_NOT_BOOLEAN())
  if (!Number.isInteger(fields.version)) return errorResult(say().k4)
  const sections = await sectionsOf(deps, style)
  const known = new Set(sections.map((section) => section.id))
  const usage = fields.usage && typeof fields.usage === 'object' ? (fields.usage as Record<string, unknown>) : null
  for (const key of Object.keys(usage ?? {})) {
    if (!known.has(key)) return errorResult(say().k94(key, [...known].join(say().k3)))
  }
  const examples = Array.isArray(fields.examples) ? (fields.examples as Record<string, unknown>[]) : null
  const edits = examples?.map((edit) => {
    const section = typeof edit.section === 'string' ? edit.section.trim() || null : undefined
    return {
      id: String(edit.id ?? ''),
      ...(typeof edit.caption === 'string' ? { caption: edit.caption } : {}),
      ...(section === undefined ? {} : { section }),
    }
  })
  for (const edit of edits ?? []) {
    if ('section' in edit && edit.section && !known.has(edit.section))
      return errorResult(say().k93(edit.id, edit.section, [...known].join(say().k2)))
  }
  const change = {
    ...(typeof fields.name === 'string' ? { name: fields.name } : {}),
    ...(typeof fields.brand === 'boolean' ? { brand: fields.brand } : {}),
    ...(usage ? { sections: usage as Record<string, string> } : {}),
    ...(edits ? { examples: edits as never } : {}),
  }
  if (!Object.keys(change).length) return errorResult(say().k1)
  return saved(deps.library.update(style.id, change, fields.version as number, 'assistant'))
}

export function createMcpHandler(deps: McpDeps, version = '0.0.0') {
  return (request: Request): Promise<Response> =>
    withAgentLanguage(requestAgentLanguage(request.headers), () => handle(request))
  async function handle(request: Request): Promise<Response> {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
    const context = {
      projectId: request.headers.get(PLUGIN_PROJECT_HEADER),
      threadId: request.headers.get(TURN_THREAD_HEADER),
      turnId: request.headers.get(TURN_ID_HEADER),
    }
    const server = new Server(
      { name: 'dfs-styles', title: say().k0, version },
      { capabilities: { tools: {} }, instructions: MCP_INSTRUCTIONS() },
    )
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: toolsFor() }))
    server.setRequestHandler(CallToolRequestSchema, async (call) =>
      callTool(deps, call.params.name, call.params.arguments, context),
    )
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    })
    await server.connect(transport)
    try {
      return await transport.handleRequest(request)
    } finally {
      await transport.close().catch(() => {})
      await server.close().catch(() => {})
    }
  }
}
