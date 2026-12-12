import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import {
  audienceMeta,
  copyOf,
  createdMeta,
  EDITOR_EFFECT_WINDOW,
  EFFECT_CURATION_AUDIENCE,
  effectDemoKey,
  HOST_HAND_OFFS_PATH,
  HostHandedOff,
  pageViewLink,
  STYLES_PLUGIN_ID,
  threadViewLink,
  windowId,
} from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { effectHandoff } from '../../shared/effect-hand-off.ts'
import {
  EFFECT_DESCRIPTION_LIMIT,
  EFFECT_DURATION_MAX,
  EFFECT_DURATION_MIN,
  EFFECT_ENTRY,
  EFFECT_FILE_TEXT_LIMIT,
  EFFECT_FPS,
  EFFECT_HEIGHT,
  EFFECT_NAME_LIMIT,
  EFFECT_UNBUILDABLE_LIMIT,
  EFFECT_WIDTH,
  type EffectDraftDetail,
  type EffectFile,
  originLine,
} from '../../shared/effects.ts'
import { effectToolsText } from '../agent-text/effects/tools.ts'
import { readHead } from '../blobs.ts'
import { effectsServiceCopy } from '../copy/effects/service.ts'
import { toolTitlesCopy } from '../copy/tool-titles.ts'
import { decodeText, extensionOf, kindOf } from '../files.ts'
import { readFolder } from '../folder.ts'
import type { HostClient } from '../host-client.ts'
import type { Origins } from '../origins.ts'
import type { PackageFile } from '../zip.ts'
import { EFFECT_DIR, HARNESS_DIR } from './bench.ts'
import { effectFilePathProblem, NO_EFFECT_DRAFT } from './library.ts'
import type { EffectService } from './service.ts'

const say = () => agentCopy(effectToolsText)

export const GET_EFFECT_DRAFT = 'get_effect_draft'
export const READ_EFFECT_ORIGINAL = 'read_effect_original'
export const READ_EFFECT_FILE = 'read_effect_file'
export const WRITE_EFFECT_FILE = 'write_effect_file'
export const REMOVE_EFFECT_FILE = 'remove_effect_file'
export const UPDATE_EFFECT_DRAFT = 'update_effect_draft'
export const GRAB_EFFECT_FRAMES = 'grab_effect_frames'
export const FINISH_EFFECT = 'finish_effect'
export const SAVE_AS_EFFECT = 'save_as_effect'
export const LIST_EFFECTS = 'list_effects'
export const GET_EFFECT = 'get_effect'
export const EFFECT_CURATION_TOOLS = [
  GET_EFFECT_DRAFT,
  READ_EFFECT_ORIGINAL,
  READ_EFFECT_FILE,
  WRITE_EFFECT_FILE,
  REMOVE_EFFECT_FILE,
  UPDATE_EFFECT_DRAFT,
  GRAB_EFFECT_FRAMES,
  FINISH_EFFECT,
]
export const EFFECT_TOOLS = [...EFFECT_CURATION_TOOLS, SAVE_AS_EFFECT, LIST_EFFECTS, GET_EFFECT]

export const EFFECT_SKILL_NOTE = (): string => say().k71
export const REFERENCE_SKILL_NOTE = (): string => say().k70
export const DEMO_FRAMES_LIMIT = 6
export const PAGE_CHARS = 12000
export const FRAMES_LIMIT = 8
export const SAVE_FILES_LIMIT = 40
export const SAVE_BYTES_LIMIT = 300_000_000

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const WRITES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
const ID = () => ({ type: 'string', description: say().k69 })

export interface EffectToolDeps {
  effects: EffectService
  host: Pick<HostClient, 'get'> | null
  projects: { dirOf: (projectId: string) => Promise<string> } | null
  origins: Origins | null
}

export interface EffectCallContext {
  projectId: string | null
  threadId: string | null
}

type Content = CallToolResult['content'][number]

function object(properties: Record<string, object>, required: string[] = []) {
  return { type: 'object' as const, properties, required, additionalProperties: false }
}

function errorResult(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

function json(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] }
}

function text(value: string): Content {
  return { type: 'text', text: value }
}

export function effectLink(id: string) {
  return pageViewLink(STYLES_PLUGIN_ID, { params: { effect: id } })
}

export function effectTools(): Tool[] {
  return [
    ...curationToolList().map((tool) => ({ ...tool, _meta: audienceMeta(EFFECT_CURATION_AUDIENCE) })),
    saveAsEffectTool(),
    ...referenceTools(),
  ]
}

function referenceTools(): Tool[] {
  return [
    {
      name: LIST_EFFECTS,
      title: copyOf(toolTitlesCopy).listEffects,
      description: say().k68,
      inputSchema: object({}),
      annotations: { title: copyOf(toolTitlesCopy).listEffects, ...READ_ONLY },
    },
    {
      name: GET_EFFECT,
      title: copyOf(toolTitlesCopy).readEffect,
      description: say().k67(REFERENCE_SKILL_NOTE()),
      inputSchema: object({ id: { type: 'string', description: say().k66 } }, ['id']),
      annotations: { title: copyOf(toolTitlesCopy).readEffect, ...READ_ONLY },
    },
  ]
}

function saveAsEffectTool(): Tool {
  return {
    name: SAVE_AS_EFFECT,
    title: copyOf(toolTitlesCopy).saveAsEffect,
    description: say().k65,
    inputSchema: object(
      {
        name: { type: 'string', maxLength: EFFECT_NAME_LIMIT, description: say().k64 },
        files: {
          type: 'array',
          minItems: 1,
          maxItems: SAVE_FILES_LIMIT,
          items: { type: 'string' },
          description: say().k63,
        },
        note: {
          type: 'string',
          maxLength: 4000,
          description: say().k62,
        },
      },
      ['name', 'files', 'note'],
    ),
    annotations: { title: copyOf(toolTitlesCopy).saveAsEffect, ...WRITES },
  }
}

function curationToolList(): Tool[] {
  return [
    {
      name: GET_EFFECT_DRAFT,
      title: copyOf(toolTitlesCopy).viewCuratingEffect,
      description: say().k61(EFFECT_SKILL_NOTE()),
      inputSchema: object({ id: ID() }, ['id']),
      annotations: { title: copyOf(toolTitlesCopy).viewCuratingEffect, ...READ_ONLY },
    },
    {
      name: READ_EFFECT_ORIGINAL,
      title: copyOf(toolTitlesCopy).readEffectOriginal,
      description: say().k60(PAGE_CHARS),
      inputSchema: object(
        {
          id: ID(),
          path: { type: 'string', description: say().k59 },
          page: { type: 'integer', minimum: 1, description: say().k58 },
        },
        ['id', 'path'],
      ),
      annotations: { title: copyOf(toolTitlesCopy).readEffectOriginal, ...READ_ONLY },
    },
    {
      name: READ_EFFECT_FILE,
      title: copyOf(toolTitlesCopy).readEffectFile,
      description: say().k57(EFFECT_ENTRY, PAGE_CHARS),
      inputSchema: object(
        {
          id: ID(),
          path: {
            type: 'string',
            description: say().k56(EFFECT_ENTRY),
          },
          page: { type: 'integer', minimum: 1, description: say().k55 },
        },
        ['id', 'path'],
      ),
      annotations: { title: copyOf(toolTitlesCopy).readEffectFile, ...READ_ONLY },
    },
    {
      name: WRITE_EFFECT_FILE,
      title: copyOf(toolTitlesCopy).writeEffectFile,
      description: say().k54(EFFECT_ENTRY, EFFECT_FILE_TEXT_LIMIT / 1_000_000),
      inputSchema: object(
        {
          id: ID(),
          path: { type: 'string', description: say().k53(EFFECT_ENTRY) },
          text: { type: 'string', description: say().k52 },
          from: { type: 'string', description: say().k51 },
        },
        ['id', 'path'],
      ),
      annotations: { title: copyOf(toolTitlesCopy).writeEffectFile, ...WRITES },
    },
    {
      name: REMOVE_EFFECT_FILE,
      title: copyOf(toolTitlesCopy).removeEffectFile,
      description: say().k50,
      inputSchema: object({ id: ID(), path: { type: 'string', description: say().k49 } }, ['id', 'path']),
      annotations: { title: copyOf(toolTitlesCopy).removeEffectFile, ...WRITES },
    },
    {
      name: UPDATE_EFFECT_DRAFT,
      title: copyOf(toolTitlesCopy).writeEffectDescription,
      description: say().k48(EFFECT_DESCRIPTION_LIMIT, EFFECT_DURATION_MIN, EFFECT_DURATION_MAX),
      inputSchema: object(
        {
          id: ID(),
          name: { type: 'string', maxLength: EFFECT_NAME_LIMIT },
          description: { type: 'string', maxLength: EFFECT_DESCRIPTION_LIMIT },
          duration: { type: 'number', minimum: EFFECT_DURATION_MIN, maximum: EFFECT_DURATION_MAX },
          unbuildable: { type: 'string', maxLength: EFFECT_UNBUILDABLE_LIMIT },
        },
        ['id'],
      ),
      annotations: { title: copyOf(toolTitlesCopy).writeEffectDescription, ...WRITES },
    },
    {
      name: GRAB_EFFECT_FRAMES,
      title: copyOf(toolTitlesCopy).viewDemoFrames,
      description: say().k47(EFFECT_WIDTH, EFFECT_HEIGHT, FRAMES_LIMIT),
      inputSchema: object(
        {
          id: ID(),
          at: {
            type: 'array',
            minItems: 1,
            maxItems: FRAMES_LIMIT,
            items: { type: 'number', minimum: 0 },
            description: say().k46,
          },
        },
        ['id', 'at'],
      ),
      annotations: { title: copyOf(toolTitlesCopy).viewDemoFrames, ...READ_ONLY },
    },
    {
      name: FINISH_EFFECT,
      title: copyOf(toolTitlesCopy).saveEffect,
      description: say().k45,
      inputSchema: object({ id: ID(), coverAt: { type: 'number', minimum: 0, description: say().k44 } }, ['id']),
      annotations: { title: copyOf(toolTitlesCopy).saveEffect, ...WRITES },
    },
  ]
}

function draftOf(deps: EffectToolDeps, fields: Record<string, unknown>) {
  const id = typeof fields.id === 'string' ? fields.id.trim() : ''
  const draft = deps.effects.library.draft(id)
  if (draft) return draft
  const effect = deps.effects.library.get(id)
  return effect ? say().k43(effect.state.name) : say().k73(id || say().k42)
}

function fileBrief(file: EffectFile) {
  return { path: file.path, kind: file.kind, size: file.size }
}

export function editorDemoTarget(draft: { id: string }, isDraft: boolean) {
  return {
    window: windowId('editor', EDITOR_EFFECT_WINDOW),
    key: effectDemoKey(draft.id, isDraft),
    title: copyOf(effectsServiceCopy).demoWindow,
  }
}

function demoLink(draft: EffectDraftDetail, threadId: string | null) {
  if (!threadId) return null
  const target = editorDemoTarget(draft, true)
  return threadViewLink(threadId, { window: target.window, key: target.key })
}

function getDraft(draft: EffectDraftDetail, context: EffectCallContext) {
  const { state } = draft
  return json({
    id: draft.id,
    kind: draft.kind === 'new' ? say().k41 : say().k40(draft.base),
    link: effectLink(draft.id),
    demo: demoLink(draft, context.threadId),
    name: state.name,
    description: state.description,
    duration: state.duration,
    ...(state.unbuildable ? { unbuildable: state.unbuildable } : {}),
    origin: originLine(state.origin),
    links: state.links,
    originals: state.originals.map(fileBrief),
    files: state.files.map(fileBrief),
    bench: {
      size: `${EFFECT_WIDTH}×${EFFECT_HEIGHT}`,
      fps: EFFECT_FPS,
      entry: EFFECT_ENTRY,
      note: say().k39(EFFECT_ENTRY),
    },
    framesGrabbed: draft.frames,
  })
}

async function readStored(
  deps: EffectToolDeps,
  files: readonly EffectFile[],
  where: string,
  fields: Record<string, unknown>,
) {
  const wanted = typeof fields.path === 'string' ? fields.path.trim().replace(/^\/+/, '') : ''
  const file = files.find((item) => item.path === wanted)
  if (!file) return errorResult(say().k38(where, wanted))
  const head = { path: file.path, kind: file.kind, size: file.size }
  const { media, blobs } = deps.effects
  if (file.kind === 'text' || file.kind === 'markdown' || extensionOf(file.path) === 'svg') {
    const all = decodeText(readHead(blobs.file(file.hash), file.size)).text
    const pages = Math.max(1, Math.ceil(all.length / PAGE_CHARS))
    const page = Number.isInteger(fields.page) ? Math.min(Math.max(fields.page as number, 1), pages) : 1
    return {
      content: [
        text(JSON.stringify({ ...head, page, pages })),
        text(all.slice((page - 1) * PAGE_CHARS, page * PAGE_CHARS)),
      ],
    }
  }
  const animated = file.kind === 'video' || extensionOf(file.path) === 'gif'
  if (animated) {
    const probe = await media.probe(file.hash)
    const frames = await media.frames(file.hash)
    const content: Content[] = [text(JSON.stringify({ ...head, duration: probe.duration, frames: frames.length }))]
    for (const frame of frames) {
      content.push(text(say().k37(frame.at.toFixed(2))))
      content.push({ type: 'image', data: (await readFile(frame.file)).toString('base64'), mimeType: 'image/jpeg' })
    }
    return { content }
  }
  if (file.kind === 'image') {
    const type = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }[extensionOf(file.path)]
    const image = await media.agentImage(file.hash, type ?? 'image/other', file.size)
    if (!image) return json({ ...head, note: say().k36 })
    const picture: Content = { type: 'image', data: image.bytes.toString('base64'), mimeType: image.mimeType }
    return { content: [text(JSON.stringify(head)), picture] }
  }
  return json({
    ...head,
    note: where === say().k35 ? say().k34 : say().k33,
  })
}

function writeFile(deps: EffectToolDeps, draft: EffectDraftDetail, fields: Record<string, unknown>) {
  const target = effectFilePathProblem(typeof fields.path === 'string' ? fields.path : '')
  if (!target.ok) return errorResult(target.error)
  const { blobs, library } = deps.effects
  let file: EffectFile
  if (typeof fields.text === 'string') {
    const bytes = Buffer.from(fields.text, 'utf8')
    if (bytes.length > EFFECT_FILE_TEXT_LIMIT) return errorResult(say().k32(EFFECT_FILE_TEXT_LIMIT / 1_000_000))
    const stored = blobs.putBytes(bytes)
    file = { path: target.path, hash: stored.hash, size: stored.size, kind: kindOf(target.path, bytes) }
  } else if (typeof fields.from === 'string') {
    const from = draft.state.originals.find((item) => item.path === (fields.from as string).trim())
    if (!from) return errorResult(say().k31(fields.from))
    file = { path: target.path, hash: from.hash, size: from.size, kind: from.kind }
  } else return errorResult(say().k30)
  const result = library.writeFile(draft.id, file)
  if (!result.ok) return errorResult(result.error)
  deps.effects.draftBench(draft.id)
  return json({ ok: true, path: file.path, size: file.size, files: result.value.state.files.map(fileBrief) })
}

async function grabFrames(deps: EffectToolDeps, draft: EffectDraftDetail, fields: Record<string, unknown>) {
  const times = Array.isArray(fields.at)
    ? fields.at.filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0)
    : []
  if (!times.length) return errorResult(say().k29)
  if (!draft.state.files.some((file) => file.path === EFFECT_ENTRY)) return errorResult(say().k28(EFFECT_ENTRY))
  const clamped = times.slice(0, FRAMES_LIMIT).map((time) => Math.min(time, Math.max(draft.state.duration - 0.01, 0)))
  const result = await deps.effects.grabFrames(draft.id, clamped)
  if (!result.ok) return errorResult(result.error)
  const content: Content[] = [
    text(
      JSON.stringify({
        at: clamped,
        ...(result.notes.length ? { pageErrors: result.notes } : {}),
        note: say().k27,
      }),
    ),
  ]
  for (const [index, png] of result.pngs.entries()) {
    content.push(text(say().k26(clamped[index])))
    content.push({ type: 'image', data: png.toString('base64'), mimeType: 'image/png' })
  }
  return { content }
}

async function finish(deps: EffectToolDeps, draft: EffectDraftDetail, fields: Record<string, unknown>) {
  const coverAt = typeof fields.coverAt === 'number' && Number.isFinite(fields.coverAt) ? fields.coverAt : null
  const result = await deps.effects.finish(draft.id, coverAt)
  if (!result.ok) return errorResult(result.error)
  const effect = result.value
  return {
    content: [
      text(
        JSON.stringify({
          ok: true,
          id: effect.id,
          name: effect.state.name,
          version: effect.version,
          demo: effect.state.demo !== null,
          link: effectLink(effect.id),
        }),
      ),
    ],
    _meta: createdMeta([{ window: STYLES_PLUGIN_ID, params: { effect: effect.id } }]),
  }
}

async function collectFiles(dirOfProject: string | null, wanted: readonly string[], deps: EffectToolDeps) {
  const files: PackageFile[] = []
  for (const raw of wanted) {
    const given = raw.trim()
    if (!given) continue
    const inProject = !path.isAbsolute(given) && !given.startsWith('~')
    if (inProject && !dirOfProject) return { ok: false as const, error: say().k25(given) }
    const absolute = inProject
      ? path.resolve(dirOfProject as string, given)
      : path.resolve(given.replace(/^~/, process.env.HOME ?? '~'))
    if (inProject && path.relative(dirOfProject as string, absolute).startsWith('..'))
      return { ok: false as const, error: say().k24(given) }
    const label = inProject ? path.relative(dirOfProject as string, absolute) : path.basename(absolute)
    let info: Awaited<ReturnType<typeof stat>>
    try {
      info = await stat(absolute)
    } catch {
      return { ok: false as const, error: say().k23(given) }
    }
    if (info.isDirectory()) {
      const read = await readFolder(absolute, deps.effects.blobs)
      if (!read.ok) return { ok: false as const, error: read.error }
      for (const file of read.files) files.push({ ...file, path: `${label}/${file.path}` })
      continue
    }
    if (!info.isFile()) return { ok: false as const, error: say().k22(given) }
    if (info.size > SAVE_BYTES_LIMIT) return { ok: false as const, error: say().k21(given) }
    const bytes = await readFile(absolute)
    const stored = deps.effects.blobs.putBytes(bytes)
    files.push({ path: label, hash: stored.hash, size: stored.size, kind: kindOf(label, bytes.subarray(0, 4096)) })
  }
  const total = files.reduce((sum, file) => sum + file.size, 0)
  if (total > SAVE_BYTES_LIMIT) return { ok: false as const, error: say().k20(SAVE_BYTES_LIMIT / 1_000_000) }
  if (!files.length) return { ok: false as const, error: say().k19 }
  return { ok: true as const, files }
}

async function saveAsEffect(deps: EffectToolDeps, fields: Record<string, unknown>, context: EffectCallContext) {
  if (!context.threadId) return errorResult(say().k18)
  if (!deps.host) return errorResult(say().k17)
  const wanted = Array.isArray(fields.files)
    ? fields.files.filter((item): item is string => typeof item === 'string')
    : []
  if (!wanted.length) return errorResult(say().k16)
  let projectDir: string | null = null
  if (context.projectId && deps.projects) {
    try {
      projectDir = await deps.projects.dirOf(context.projectId)
    } catch (error) {
      return errorResult(say().k15((error as Error).message))
    }
  }
  const collected = await collectFiles(projectDir, wanted.slice(0, SAVE_FILES_LIMIT), deps)
  if (!collected.ok) return errorResult(collected.error)
  const [project, thread] = await Promise.all([
    context.projectId && deps.origins ? deps.origins.projectName(context.projectId) : null,
    deps.origins ? deps.origins.threadTitle(context.threadId) : null,
  ])
  const created = deps.effects.createDraft({
    name: typeof fields.name === 'string' ? fields.name : '',
    links: [],
    pasted: '',
    note: typeof fields.note === 'string' ? fields.note : '',
    origin: { kind: 'project', project, thread },
    originals: collected.files,
  })
  if (!created.ok) {
    deps.effects.library.sweep(collected.files.map((file) => file.hash))
    return errorResult(created.error)
  }
  const draft = created.value
  const card = effectHandoff(draft)
  let handed: HostHandedOff
  try {
    const res = await deps.host.get(HOST_HAND_OFFS_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ threadId: context.threadId, ...card }),
    })
    const body = await res.json().catch(() => null)
    const parsed = HostHandedOff.safeParse(body)
    if (!res.ok || !parsed.success) throw new Error((body as { error?: string } | null)?.error ?? say().k14(res.status))
    handed = parsed.data
  } catch (error) {
    deps.effects.discard(draft.id)
    return errorResult(say().k13((error as Error).message))
  }
  deps.effects.setThread(draft.id, { id: handed.threadId, title: handed.title, link: handed.link })
  return {
    content: [
      text(
        JSON.stringify({
          ok: true,
          id: draft.id,
          name: draft.name,
          originals: draft.state.originals.length,
          curation: { thread: handed.threadId, title: handed.title, link: handed.link },
          note: say().k12,
        }),
      ),
    ],
    _meta: createdMeta([{ window: STYLES_PLUGIN_ID, params: { effect: draft.id } }]),
  }
}

function listEffects(deps: EffectToolDeps) {
  const effects = deps.effects.library.list().effects.map((effect) => ({
    id: effect.id,
    name: effect.name,
    summary: effect.summary,
    ...(effect.unbuildable ? { demo: say().k11 } : {}),
  }))
  return json({ effects, note: effects.length ? REFERENCE_SKILL_NOTE() : say().k10 })
}

function pickEvenly<T>(items: readonly T[], wanted: number) {
  if (items.length <= wanted) return [...items]
  return Array.from(
    { length: wanted },
    (_, index) => items[Math.round((index * (items.length - 1)) / (wanted - 1))] as T,
  )
}

function findEffect(deps: EffectToolDeps, raw: string) {
  const { library } = deps.effects
  const byId = library.get(raw)
  if (byId) return byId
  const wanted = raw.toLowerCase()
  const named = library.list().effects.filter((effect) => effect.name.toLowerCase() === wanted)
  return named.length === 1 && named[0] ? library.get(named[0].id) : null
}

async function getEffect(deps: EffectToolDeps, fields: Record<string, unknown>, context: EffectCallContext) {
  const raw = typeof fields.id === 'string' ? fields.id.trim() : ''
  const effect = findEffect(deps, raw)
  if (!effect) return errorResult(say().k72(raw || say().k9))
  if (effect.deleted) return errorResult(say().k8(effect.state.name))
  const { state } = effect
  const dir = state.files.length ? deps.effects.versionBench(effect.id) : null
  const files = dir
    ? state.files.map((file) => ({
        path: file.path,
        file: path.join(dir, EFFECT_DIR, file.path),
        size: file.size,
      }))
    : []
  const frames = state.demo ? pickEvenly(await deps.effects.media.frames(state.demo.hash), DEMO_FRAMES_LIMIT) : []
  const target = editorDemoTarget(effect, false)
  const demo = context.threadId ? threadViewLink(context.threadId, { window: target.window, key: target.key }) : null
  const head = {
    id: effect.id,
    name: state.name,
    version: effect.version,
    link: effectLink(effect.id),
    duration: state.duration,
    ...(state.unbuildable ? { unbuildable: state.unbuildable } : {}),
    ...(demo && state.demo ? { demo } : {}),
    files,
    ...(dir
      ? {
          bench: {
            dir,
            note: say().k7(EFFECT_WIDTH, EFFECT_HEIGHT, HARNESS_DIR, HARNESS_DIR),
          },
        }
      : {}),
    skill: REFERENCE_SKILL_NOTE(),
  }
  const content: Content[] = [text(JSON.stringify(head, null, 2)), text(say().k6(state.description))]
  if (frames.length) content.push(text(say().k5(frames.length, state.duration)))
  for (const frame of frames) {
    content.push(text(say().k4(frame.at.toFixed(2))))
    content.push({ type: 'image', data: (await readFile(frame.file)).toString('base64'), mimeType: 'image/jpeg' })
  }
  return { content }
}

export async function callEffectTool(
  deps: EffectToolDeps,
  name: string,
  fields: Record<string, unknown>,
  context: EffectCallContext,
): Promise<CallToolResult> {
  if (name === SAVE_AS_EFFECT) return saveAsEffect(deps, fields, context)
  if (name === LIST_EFFECTS) return listEffects(deps)
  if (name === GET_EFFECT) return getEffect(deps, fields, context)
  const draft = draftOf(deps, fields)
  if (typeof draft === 'string') return errorResult(draft)
  if (name === GET_EFFECT_DRAFT) return getDraft(draft, context)
  if (name === READ_EFFECT_ORIGINAL) return readStored(deps, draft.state.originals, say().k3, fields)
  if (name === READ_EFFECT_FILE) return readStored(deps, draft.state.files, say().k2, fields)
  if (name === WRITE_EFFECT_FILE) return writeFile(deps, draft, fields)
  if (name === REMOVE_EFFECT_FILE) {
    const result = deps.effects.library.removeFile(draft.id, typeof fields.path === 'string' ? fields.path.trim() : '')
    if (!result.ok) return errorResult(result.error)
    deps.effects.draftBench(draft.id)
    return json({ ok: true, files: result.value.state.files.map(fileBrief) })
  }
  if (name === UPDATE_EFFECT_DRAFT) {
    const change = {
      ...(typeof fields.name === 'string' ? { name: fields.name } : {}),
      ...(typeof fields.description === 'string' ? { description: fields.description } : {}),
      ...(typeof fields.duration === 'number' ? { duration: fields.duration } : {}),
      ...(typeof fields.unbuildable === 'string' ? { unbuildable: fields.unbuildable } : {}),
    }
    if (!Object.keys(change).length) return errorResult(say().k1)
    const result = deps.effects.library.updateDraft(draft.id, change)
    if (!result.ok) return errorResult(result.error)
    deps.effects.draftBench(draft.id)
    const { state } = result.value
    return json({
      ok: true,
      name: state.name,
      duration: state.duration,
      unbuildable: state.unbuildable,
      descriptionChars: state.description.length,
    })
  }
  if (name === GRAB_EFFECT_FRAMES) return grabFrames(deps, draft, fields)
  if (name === FINISH_EFFECT) return finish(deps, draft, fields)
  return errorResult(say().k0(NO_EFFECT_DRAFT(), name))
}
