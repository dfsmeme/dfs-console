import { copyOf, EditLayer, ENGINES, engineProjectSlug } from '@dfs/contracts'
import { z } from 'zod'
import {
  PANEL_DATA_VIEWS,
  PANEL_MEDIA_CHUNK,
  PANEL_MEDIA_LIMIT,
  type PanelData,
  type PanelImage,
  type PanelMedia,
  type PanelReply,
  type PanelViews,
  RENDER_CHOICES,
  type RendersView,
  type TimelineView,
} from '../../shared/codex-panel.ts'
import type { ControlAction } from '../control-socket.ts'
import { codexPanelCopy } from '../copy/codex-panel.ts'
import { sha256 } from '../hash.ts'
import { PageBridge, PageBridgeRequest } from './page-bridge.ts'
import { type PanelSource, PluginLink } from './plugin-link.ts'

export const PANEL_ACTION = 'codex-panel'

const RENDERS_SHOWN = 20
const IMAGE_LIMIT = 8 * 1024 * 1024
const say = () => copyOf(codexPanelCopy)

const Project = z.string().max(100)
const RenderId = z.string().regex(/^rnd_[a-z0-9]{1,64}$/)
const Seconds = z.number().min(0).max(14400)

const Change = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('timeline'),
    revision: z.string().min(1).max(200),
    put: z.array(z.object({ layer: EditLayer, index: z.int().min(0).optional() })).max(50),
    remove: z.array(z.string().max(64)).max(50),
  }),
  z.object({ action: z.literal('rough-cut'), captions: z.boolean() }),
  z.object({ action: z.literal('render'), name: z.string().trim().max(120), quality: z.enum(RENDER_CHOICES) }),
  z.object({ action: z.literal('cancel-render') }),
])

export const PanelRequest = z.discriminatedUnion('do', [
  z.object({
    do: z.literal('view'),
    project: Project,
    view: z.enum(PANEL_DATA_VIEWS),
    stamp: z.string().max(64).nullable().default(null),
  }),
  z.object({ do: z.literal('change'), project: Project, change: Change }),
  z.discriminatedUnion('source', [
    z.object({ do: z.literal('image'), project: Project, source: z.literal('still'), at: Seconds }),
    z.object({ do: z.literal('image'), project: Project, source: z.literal('render'), id: RenderId }),
  ]),
  z.object({
    do: z.literal('media'),
    project: Project,
    source: z.literal('render'),
    id: RenderId,
    offset: z.int().min(0),
  }),
])
export type PanelRequest = z.infer<typeof PanelRequest>
type ViewRequest = Extract<PanelRequest, { do: 'view' }>
type ImageRequest = Extract<PanelRequest, { do: 'image' }>
type MediaRequest = Extract<PanelRequest, { do: 'media' }>
type PanelChangeBody = z.infer<typeof Change>

const EngineState = z.object({
  project: z.object({ engine: z.enum(ENGINES), dir: z.string() }).nullable(),
  problem: z.string().nullable(),
})
const Video = z.object({ width: z.number(), height: z.number(), fps: z.number(), duration: z.number() })
const Edit = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    doc: z.object({ version: z.literal(1), layers: z.array(EditLayer) }),
    revision: z.string(),
    video: Video,
  }),
  z.object({ ok: z.literal(false), error: z.string() }),
])
const EditSaved = z.object({
  ok: z.boolean(),
  revision: z.string().optional(),
  conflict: z.boolean().default(false),
  error: z.string().default(''),
})

const Target = z.object({ engine: z.enum(ENGINES), dir: z.string(), problem: z.string().nullable() })
const Renders = z.object({
  active: z
    .object({
      id: z.string(),
      round: z.number(),
      name: z.string(),
      phase: z.string(),
      percent: z.number().nullable(),
      etaMs: z.number().nullable(),
      startedAt: z.number(),
    })
    .nullable(),
  records: z.array(
    z.object({
      id: z.string(),
      round: z.number(),
      name: z.string(),
      result: z.string(),
      finishedAt: z.number(),
      outExists: z.boolean(),
      failure: z.object({ reason: z.string() }).nullable(),
      media: z
        .object({
          duration: z.number().nullable(),
          width: z.number().nullable(),
          height: z.number().nullable(),
          size: z.number(),
        })
        .nullable(),
      store: z.object({ assetId: z.string().nullable() }),
    }),
  ),
  defaultName: z.string(),
  settings: z.looseObject({}),
  targets: z.array(Target),
})
const Compositions = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  compositions: z.array(z.object({ id: z.string() })),
})
const Done = z.object({ ok: z.boolean(), error: z.string().optional() })

const settled = (answer: z.infer<typeof Done>): PanelReply =>
  answer.ok ? { ok: true } : { ok: false, conflict: false, error: answer.error ?? '' }

export class CodexPanel {
  readonly #link: PluginLink
  readonly #pages: PageBridge

  constructor(source: PanelSource) {
    this.#link = new PluginLink(source)
    this.#pages = new PageBridge(this.#link)
  }

  async handle(body: unknown, signal?: AbortSignal) {
    const page = PageBridgeRequest.safeParse(body)
    if (page.success) return this.#pages.handle(page.data, signal)
    const request = PanelRequest.parse(body)
    this.#link.requireProject(request.project)
    switch (request.do) {
      case 'view':
        return this.#view(request, signal)
      case 'change':
        return this.#change(request.project, request.change, signal)
      case 'image':
        return this.#image(request, signal)
      default:
        return this.#media(request, signal)
    }
  }

  async #view(request: ViewRequest, signal?: AbortSignal): Promise<PanelData> {
    const data = await this.#read(request, signal)
    const stamp = sha256(JSON.stringify(data)).slice(0, 16)
    return { stamp, data: stamp === request.stamp ? null : data }
  }

  #read(request: ViewRequest, signal?: AbortSignal): Promise<PanelViews[ViewRequest['view']]> {
    return request.view === 'timeline'
      ? this.#timeline(request.project, signal)
      : this.#renders(request.project, signal)
  }

  async #engine(project: string, signal?: AbortSignal) {
    return this.#link.json(EngineState, project, 'editor', 'api/engines', { signal })
  }

  async #webEdit(project: string, signal?: AbortSignal) {
    const { project: target } = await this.#engine(project, signal)
    if (target?.engine !== 'web') throw new Error(say().noTimeline)
    return `${engineApi(target)}/edit`
  }

  async #timeline(project: string, signal?: AbortSignal): Promise<TimelineView> {
    const { project: target, problem } = await this.#engine(project, signal)
    const empty = { engine: target?.engine ?? null, problem, revision: null, video: null, layers: [] }
    if (target?.engine !== 'web') return empty
    const edit = await this.#link.json(Edit, project, 'editor', `${engineApi(target)}/edit`, { signal })
    if (!edit.ok) return { ...empty, problem: edit.error }
    return { ...empty, revision: edit.revision, video: edit.video, layers: edit.doc.layers }
  }

  async #renders(project: string, signal?: AbortSignal): Promise<RendersView> {
    const state = await this.#link.json(Renders, project, 'editor', 'api/renders', { signal })
    const [target] = state.targets
    return {
      active: state.active,
      records: state.records.slice(0, RENDERS_SHOWN).map((record) => ({
        id: record.id,
        round: record.round,
        name: record.name,
        result: record.result,
        at: record.finishedAt,
        playable: record.outExists && record.result === 'done',
        assetId: record.store.assetId,
        failure: record.failure?.reason ?? null,
        duration: record.media?.duration ?? null,
        width: record.media?.width ?? null,
        height: record.media?.height ?? null,
        size: record.media?.size ?? null,
      })),
      defaultName: state.defaultName,
      ready: !!target && !target.problem,
      problem: target?.problem ?? null,
    }
  }

  async #change(project: string, change: PanelChangeBody, signal?: AbortSignal): Promise<PanelReply> {
    const post = <T extends z.ZodType>(schema: T, path: string, body: unknown = {}) =>
      this.#link.json(schema, project, 'editor', path, { method: 'POST', body, signal })
    switch (change.action) {
      case 'timeline':
        return this.#editTimeline(project, change, signal)
      case 'rough-cut': {
        const path = `${await this.#webEdit(project, signal)}/rough`
        const answer = await post(EditSaved, path, { captions: change.captions })
        return answer.ok ? { ok: true } : { ok: false, conflict: answer.conflict, error: answer.error }
      }
      case 'render':
        return this.#render(project, change, signal)
      default:
        return settled(await post(Done, 'api/renders/cancel'))
    }
  }

  async #editTimeline(
    project: string,
    { revision, put, remove }: Extract<PanelChangeBody, { action: 'timeline' }>,
    signal?: AbortSignal,
  ): Promise<PanelReply> {
    const path = await this.#webEdit(project, signal)
    const current = await this.#link.json(Edit, project, 'editor', path, { signal })
    if (!current.ok) return { ok: false, conflict: false, error: current.error }
    if (current.revision !== revision) return { ok: false, conflict: true, error: say().layerMoved }
    const gone = new Set(remove)
    const layers = current.doc.layers.filter((layer) => !gone.has(layer.id))
    for (const { layer, index } of put) {
      const at = layers.findIndex(({ id }) => id === layer.id)
      if (at >= 0) layers[at] = layer
      else layers.splice(index ?? layers.length, 0, layer)
    }
    const saved = await this.#link.json(EditSaved, project, 'editor', path, {
      method: 'PUT',
      body: { revision, doc: { version: 1, layers } },
      signal,
    })
    return saved.ok
      ? { ok: true, revision: saved.revision }
      : { ok: false, conflict: saved.conflict, error: saved.conflict ? say().layerMoved : saved.error }
  }

  async #render(
    project: string,
    { name, quality }: Extract<PanelChangeBody, { action: 'render' }>,
    signal?: AbortSignal,
  ): Promise<PanelReply> {
    const state = await this.#link.json(Renders, project, 'editor', 'api/renders', { signal })
    const [target] = state.targets
    if (!target || target.problem) return { ok: false, conflict: false, error: target?.problem ?? say().noRender }
    const { engine, dir } = target
    const list = await this.#link.json(
      Compositions,
      project,
      'editor',
      `api/renders/compositions?${new URLSearchParams({ engine, dir })}`,
      { signal },
    )
    const [composition] = list.compositions
    if (!list.ok || !composition) return { ok: false, conflict: false, error: list.error || say().noRender }
    return settled(
      await this.#link.json(Done, project, 'editor', 'api/renders', {
        method: 'POST',
        body: {
          engine,
          dir,
          composition: composition.id,
          name: name || state.defaultName,
          note: '',
          settings: { ...state.settings, quality },
        },
        signal,
      }),
    )
  }

  async #image(request: ImageRequest, signal?: AbortSignal): Promise<PanelImage> {
    const path = await this.#imagePath(request, signal)
    const { response, name } = await this.#link.fetch(request.project, 'editor', path, {}, signal)
    const mimeType = (response.headers.get('content-type') ?? '').split(';')[0] ?? ''
    if (mimeType === 'application/json') {
      const problem = z.object({ error: z.string() }).safeParse(await response.json().catch(() => null))
      throw new Error(problem.success ? problem.data.error : say().noImage)
    }
    if (!response.ok) throw new Error(say().failed(name, response.status))
    const bytes = Buffer.from(await response.arrayBuffer())
    if (!bytes.length || bytes.length > IMAGE_LIMIT || !mimeType.startsWith('image/')) throw new Error(say().noImage)
    return { mimeType, data: bytes.toString('base64') }
  }

  async #imagePath(request: ImageRequest, signal?: AbortSignal) {
    if (request.source === 'render') return `api/renders/${request.id}/thumbnail`
    const { project: target } = await this.#engine(request.project, signal)
    if (!target) throw new Error(say().noImage)
    return `${engineApi(target)}/still?seconds=${request.at}`
  }

  async #media({ project, id, offset }: MediaRequest, signal?: AbortSignal): Promise<PanelMedia> {
    const headers = { range: `bytes=${offset}-${offset + PANEL_MEDIA_CHUNK - 1}` }
    const { response } = await this.#link.fetch(project, 'editor', `h/render-out/${id}.mp4`, { headers }, signal)
    const size = Number(/\/(\d+)$/.exec(response.headers.get('content-range') ?? '')?.[1])
    if (response.status !== 206 || !size || size > PANEL_MEDIA_LIMIT) {
      await response.body?.cancel()
      throw new Error(size > PANEL_MEDIA_LIMIT ? say().tooLarge : say().noMedia)
    }
    const mimeType = (response.headers.get('content-type') ?? '').split(';')[0] || 'video/mp4'
    return { size, mimeType, data: Buffer.from(await response.arrayBuffer()).toString('base64') }
  }
}

function engineApi({ dir }: { dir: string }) {
  return `h/api/hyperframes/${encodeURIComponent(engineProjectSlug(dir))}`
}

export function panelActions(source: PanelSource): Record<string, ControlAction> {
  const panel = new CodexPanel(source)
  return { [PANEL_ACTION]: (body, signal) => panel.handle(body, signal) }
}
