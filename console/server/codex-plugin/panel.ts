import {
  AGENT_LANGUAGE_HEADER,
  ASSET_ID_PATTERN,
  ASSET_SIZE_QUERY,
  ASSET_SMALL_SIZE,
  ambientLanguage,
  copyOf,
  EditLayer,
  ENGINES,
  engineProjectSlug,
  localized,
  PanelLine,
  PLUGIN_PROJECT_HEADER,
  PLUGIN_TOKEN_HEADER,
  pluginBase,
  StoryboardMaterial,
} from '@dfs/contracts'
import { z } from 'zod'
import {
  type AssetsView,
  type BoardView,
  PANEL_ASSETS_PAGE,
  PANEL_MEDIA_CHUNK,
  PANEL_MEDIA_LIMIT,
  PANEL_VIEWS,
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
import { isGlobal, type PluginHost } from '../plugins/host.ts'

export const PANEL_ACTION = 'codex-panel'

const OWNER = 'codex-panel'
const READ_TIMEOUT_MS = 60_000
const RENDERS_SHOWN = 20
const IMAGE_LIMIT = 8 * 1024 * 1024
const say = () => copyOf(codexPanelCopy)

const Project = z.string().max(100)
const AssetId = z.string().regex(new RegExp(`^${ASSET_ID_PATTERN}$`))
const RenderId = z.string().regex(/^rnd_[a-z0-9]{1,64}$/)
const Seconds = z.number().min(0).max(14400)

const BoardOp = z.looseObject({
  op: z.enum(['update_panel', 'add_panels', 'remove_panel', 'move_panel']),
})
const Change = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('storyboard'),
    ops: z.array(BoardOp).min(1).max(20),
    label: z.string().max(200),
  }),
  z.object({ action: z.literal('undo-storyboard') }),
  z.object({
    action: z.literal('timeline'),
    revision: z.string().min(1).max(200),
    put: z.array(z.object({ layer: EditLayer, index: z.int().min(0).optional() })).max(50),
    remove: z.array(z.string().max(64)).max(50),
  }),
  z.object({ action: z.literal('rough-cut'), captions: z.boolean() }),
  z.object({ action: z.literal('add-asset'), asset: AssetId }),
  z.object({ action: z.literal('render'), name: z.string().trim().max(120), quality: z.enum(RENDER_CHOICES) }),
  z.object({ action: z.literal('cancel-render') }),
])

export const PanelRequest = z.discriminatedUnion('do', [
  z.object({
    do: z.literal('view'),
    project: Project,
    view: z.enum(PANEL_VIEWS),
    stamp: z.string().max(64).nullable().default(null),
    query: z.string().max(200).default(''),
    kind: z.enum(['', 'video', 'image', 'audio']).default(''),
    mine: z.boolean().default(false),
    offset: z.int().min(0).default(0),
  }),
  z.object({ do: z.literal('change'), project: Project, change: Change }),
  z.discriminatedUnion('source', [
    z.object({
      do: z.literal('image'),
      project: Project,
      source: z.literal('asset'),
      id: AssetId,
      large: z.boolean().default(false),
    }),
    z.object({ do: z.literal('image'), project: Project, source: z.literal('frame'), id: AssetId, at: Seconds }),
    z.object({ do: z.literal('image'), project: Project, source: z.literal('still'), at: Seconds }),
    z.object({ do: z.literal('image'), project: Project, source: z.literal('render'), id: RenderId }),
  ]),
  z.discriminatedUnion('source', [
    z.object({
      do: z.literal('media'),
      project: Project,
      source: z.literal('asset'),
      id: AssetId,
      offset: z.int().min(0),
    }),
    z.object({
      do: z.literal('media'),
      project: Project,
      source: z.literal('render'),
      id: RenderId,
      offset: z.int().min(0),
    }),
  ]),
])
export type PanelRequest = z.infer<typeof PanelRequest>
type ViewRequest = Extract<PanelRequest, { do: 'view' }>
type ImageRequest = Extract<PanelRequest, { do: 'image' }>
type MediaRequest = Extract<PanelRequest, { do: 'media' }>
type PanelChangeBody = z.infer<typeof Change>

export interface PanelSource {
  host: Pick<PluginHost, 'plugins' | 'ensureStarted' | 'acquire'>
  projects: () => { id: string }[]
}

const Board = z.object({
  revision: z.number(),
  readOnlyReason: z.string().nullable(),
  panels: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      version: z.number(),
      by: z.string(),
      at: z.number(),
      lines: z.array(PanelLine),
      visual: z.string(),
      notes: z.string(),
      materials: z.array(
        z.intersection(
          StoryboardMaterial,
          z.object({
            state: z.object({ label: z.string(), missing: z.string().nullable() }).nullable(),
            media: z.object({ kind: z.string(), duration: z.number().nullable() }).nullable(),
          }),
        ),
      ),
    }),
  ),
  owner: z.object({ undo: z.object({ label: z.string() }).nullable() }),
})
const BoardWrite = z.object({ ok: z.boolean(), conflict: z.boolean().default(false), error: z.string().default('') })

const Assets = z.object({
  assets: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      media: z.enum(['video', 'audio', 'image', 'other']),
      duration: z.number().nullable(),
      width: z.number().nullable(),
      height: z.number().nullable(),
      size: z.number(),
      originalPlayable: z.boolean(),
      derived: z.object({ thumbnail: z.string(), preview: z.string() }),
    }),
  ),
})
const Uses = z.object({ ids: z.array(z.string()) })
const Refs = z.object({ refs: z.array(z.object({ assetId: z.string() })) })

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
  readonly #source: PanelSource

  constructor(source: PanelSource) {
    this.#source = source
  }

  async handle(body: unknown, signal?: AbortSignal) {
    const request = PanelRequest.parse(body)
    if (!this.#source.projects().some(({ id }) => id === request.project)) throw new Error(say().noProject)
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

  async #fetch(project: string, pluginId: string, path: string, init: RequestInit = {}, signal?: AbortSignal) {
    const plugin = this.#source.host.plugins.find((candidate) => candidate.manifest.id === pluginId)
    if (!plugin) throw new Error(say().noPlugin(pluginId))
    const name = localized(plugin.manifest.name)
    const instance = isGlobal(plugin) ? null : project
    const status = await this.#source.host.ensureStarted(instance, pluginId)
    const target = status?.state === 'running' ? this.#source.host.acquire(instance, pluginId) : undefined
    if (!target) throw new Error(say().notRunning(name))
    const timeout = AbortSignal.timeout(READ_TIMEOUT_MS)
    const response = await fetch(`http://127.0.0.1:${target.port}${pluginBase(instance, pluginId)}${path}`, {
      ...init,
      headers: {
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...init.headers,
        [PLUGIN_TOKEN_HEADER]: target.token,
        [PLUGIN_PROJECT_HEADER]: project,
        [AGENT_LANGUAGE_HEADER]: ambientLanguage(),
      },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
    return { response, name }
  }

  async #json<T extends z.ZodType>(
    schema: T,
    project: string,
    pluginId: string,
    path: string,
    options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
  ): Promise<z.output<T>> {
    const { response, name } = await this.#fetch(
      project,
      pluginId,
      path,
      { method: options.method, body: options.body === undefined ? undefined : JSON.stringify(options.body) },
      options.signal,
    )
    const text = await response.text()
    if (!response.ok) {
      const reason = z.object({ error: z.string() }).safeParse(jsonOf(text))
      throw new Error(say().failed(name, reason.success ? reason.data.error : response.status))
    }
    const parsed = schema.safeParse(jsonOf(text))
    if (!parsed.success) throw new Error(say().failed(name, z.prettifyError(parsed.error).slice(0, 200)))
    return parsed.data
  }

  async #view(request: ViewRequest, signal?: AbortSignal): Promise<PanelData> {
    const data = await this.#read(request, signal)
    const stamp = sha256(JSON.stringify(data)).slice(0, 16)
    return { stamp, data: stamp === request.stamp ? null : data }
  }

  #read(request: ViewRequest, signal?: AbortSignal): Promise<PanelViews[ViewRequest['view']]> {
    if (request.view === 'storyboard') return this.#board(request.project, signal)
    if (request.view === 'assets') return this.#assets(request, signal)
    if (request.view === 'timeline') return this.#timeline(request.project, signal)
    return this.#renders(request.project, signal)
  }

  async #board(project: string, signal?: AbortSignal): Promise<BoardView> {
    const board = await this.#json(Board, project, 'storyboard', `api/storyboard?owner=${OWNER}`, { signal })
    return {
      revision: board.revision,
      readOnlyReason: board.readOnlyReason,
      panels: board.panels,
      undo: board.owner.undo?.label ?? null,
    }
  }

  async #assets(request: ViewRequest, signal?: AbortSignal): Promise<AssetsView> {
    const { project, query, kind, mine, offset } = request
    const search = new URLSearchParams({ current: project, ...(query ? { q: query } : {}) })
    const here = new URLSearchParams({ project })
    const [list, uses, { refs }] = await Promise.all([
      this.#json(Assets, project, 'assets', `api/assets?${search}`, { signal }),
      this.#json(Uses, project, 'assets', `api/project-uses?${here}`, { signal }),
      this.#json(Refs, project, 'assets', `api/refs?${here}`, { signal }),
    ])
    const used = new Set([...uses.ids, ...refs.map(({ assetId }) => assetId)])
    const found = list.assets.filter((asset) => (!kind || asset.media === kind) && (!mine || used.has(asset.id)))
    return {
      total: found.length,
      assets: found.slice(offset, offset + PANEL_ASSETS_PAGE).map(({ derived, originalPlayable, ...asset }) => ({
        ...asset,
        playable: asset.media === 'video' && (derived.preview === 'ready' || originalPlayable),
        picture: derived.thumbnail === 'ready',
        used: used.has(asset.id),
      })),
    }
  }

  async #engine(project: string, signal?: AbortSignal) {
    return this.#json(EngineState, project, 'editor', 'api/engines', { signal })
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
    const edit = await this.#json(Edit, project, 'editor', `${engineApi(target)}/edit`, { signal })
    if (!edit.ok) return { ...empty, problem: edit.error }
    return { ...empty, revision: edit.revision, video: edit.video, layers: edit.doc.layers }
  }

  async #renders(project: string, signal?: AbortSignal): Promise<RendersView> {
    const state = await this.#json(Renders, project, 'editor', 'api/renders', { signal })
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
    const send = (pluginId: string, path: string, body: unknown = {}) => ({ project, pluginId, path, body })
    const post = async <T extends z.ZodType>(schema: T, to: ReturnType<typeof send>) =>
      this.#json(schema, to.project, to.pluginId, to.path, { method: 'POST', body: to.body, signal })
    switch (change.action) {
      case 'storyboard': {
        const { ops, label } = change
        const answer = await post(BoardWrite, send('storyboard', `api/storyboard/ops?owner=${OWNER}`, { ops, label }))
        return answer.ok ? { ok: true } : { ok: false, conflict: answer.conflict, error: answer.error }
      }
      case 'undo-storyboard': {
        const answer = await post(BoardWrite, send('storyboard', `api/storyboard/undo?owner=${OWNER}`))
        return answer.ok ? { ok: true } : { ok: false, conflict: answer.conflict, error: answer.error }
      }
      case 'timeline':
        return this.#editTimeline(project, change, signal)
      case 'rough-cut': {
        const path = `${await this.#webEdit(project, signal)}/rough`
        const answer = await post(EditSaved, send('editor', path, { captions: change.captions }))
        return answer.ok ? { ok: true } : { ok: false, conflict: answer.conflict, error: answer.error }
      }
      case 'add-asset':
        return settled(
          await post(Done, send('assets', `api/assets/${change.asset}/add-to-project`, { projectId: project })),
        )
      case 'render':
        return this.#render(project, change, signal)
      default:
        return settled(await post(Done, send('editor', 'api/renders/cancel')))
    }
  }

  async #editTimeline(
    project: string,
    { revision, put, remove }: Extract<PanelChangeBody, { action: 'timeline' }>,
    signal?: AbortSignal,
  ): Promise<PanelReply> {
    const path = await this.#webEdit(project, signal)
    const current = await this.#json(Edit, project, 'editor', path, { signal })
    if (!current.ok) return { ok: false, conflict: false, error: current.error }
    if (current.revision !== revision) return { ok: false, conflict: true, error: say().layerMoved }
    const gone = new Set(remove)
    const layers = current.doc.layers.filter((layer) => !gone.has(layer.id))
    for (const { layer, index } of put) {
      const at = layers.findIndex(({ id }) => id === layer.id)
      if (at >= 0) layers[at] = layer
      else layers.splice(index ?? layers.length, 0, layer)
    }
    const saved = await this.#json(EditSaved, project, 'editor', path, {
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
    const state = await this.#json(Renders, project, 'editor', 'api/renders', { signal })
    const [target] = state.targets
    if (!target || target.problem) return { ok: false, conflict: false, error: target?.problem ?? say().noRender }
    const { engine, dir } = target
    const list = await this.#json(
      Compositions,
      project,
      'editor',
      `api/renders/compositions?${new URLSearchParams({ engine, dir })}`,
      { signal },
    )
    const [composition] = list.compositions
    if (!list.ok || !composition) return { ok: false, conflict: false, error: list.error || say().noRender }
    return settled(
      await this.#json(Done, project, 'editor', 'api/renders', {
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
    const [pluginId, path] = await this.#imagePath(request, signal)
    const { response, name } = await this.#fetch(request.project, pluginId, path, {}, signal)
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

  async #imagePath(request: ImageRequest, signal?: AbortSignal): Promise<[string, string]> {
    if (request.source === 'asset')
      return [
        'assets',
        `api/assets/${request.id}/thumbnail${request.large ? '' : `?${ASSET_SIZE_QUERY}=${ASSET_SMALL_SIZE}`}`,
      ]
    if (request.source === 'frame') return ['assets', `api/assets/${request.id}/frame?t=${request.at}`]
    if (request.source === 'render') return ['editor', `api/renders/${request.id}/thumbnail`]
    const { project: target } = await this.#engine(request.project, signal)
    if (!target) throw new Error(say().noImage)
    return ['editor', `${engineApi(target)}/still?seconds=${request.at}`]
  }

  async #media(request: MediaRequest, signal?: AbortSignal): Promise<PanelMedia> {
    const { project, offset } = request
    const headers = { range: `bytes=${offset}-${offset + PANEL_MEDIA_CHUNK - 1}` }
    const paths: [string, string][] =
      request.source === 'render'
        ? [['editor', `h/render-out/${request.id}.mp4`]]
        : [
            ['assets', `api/assets/${request.id}/preview`],
            ['assets', `api/assets/${request.id}/file`],
          ]
    for (const [pluginId, path] of paths) {
      const { response } = await this.#fetch(project, pluginId, path, { headers }, signal)
      const size = Number(/\/(\d+)$/.exec(response.headers.get('content-range') ?? '')?.[1])
      if (response.status !== 206 || !size) {
        await response.body?.cancel()
        continue
      }
      if (size > PANEL_MEDIA_LIMIT) {
        await response.body?.cancel()
        throw new Error(say().tooLarge)
      }
      const mimeType = (response.headers.get('content-type') ?? '').split(';')[0] || 'video/mp4'
      return { size, mimeType, data: Buffer.from(await response.arrayBuffer()).toString('base64') }
    }
    throw new Error(say().noMedia)
  }
}

function engineApi({ dir }: { dir: string }) {
  return `h/api/hyperframes/${encodeURIComponent(engineProjectSlug(dir))}`
}

function jsonOf(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

export function panelActions(source: PanelSource): Record<string, ControlAction> {
  const panel = new CodexPanel(source)
  return { [PANEL_ACTION]: (body, signal) => panel.handle(body, signal) }
}
