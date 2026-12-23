import {
  copyOf,
  HostEvent,
  type HostProject,
  LANGUAGE_CHANGED_EVENT,
  PLUGIN_CALLER_HEADER,
  PLUGIN_PROJECT_HEADER,
  type PluginDailyReply,
  ProjectId,
  setAmbientLanguage,
  type TopicBriefResponse,
} from '@dfs/contracts'
import { agentLanguageMiddleware } from '@dfs/plugin-server/agent-language'
import type { LibraryClient } from '@dfs/plugin-server/host-client'
import { projectDeleteRoute } from '@dfs/plugin-server/project-delete'
import type { WorkTracker } from '@dfs/plugin-server/work'
import { Hono } from 'hono'
import { z } from 'zod'
import {
  type FoldersResponse,
  JOB_KINDS,
  type JobsResponse,
  type JobView,
  type LeadsResponse,
  type MaterialKind,
  NOTE_LIMIT,
  SUPPLEMENT_ASSETS_LIMIT,
  TOPIC_KINDS,
  type TopicResponse,
  type TopicsResponse,
  type TopicView,
  type WriteResponse,
} from '../shared/api.ts'
import { type Collector, type FeedReader, readFeed } from './collector.ts'
import { appCopy } from './copy/app.ts'
import { topicsCopy } from './copy/topics.ts'
import type { Leads } from './leads.ts'
import { type Notes, NotesError } from './notes.ts'
import { type MaterialInput, RefusedError, type Topics } from './topics.ts'

const NO_CACHE = { 'Cache-Control': 'no-store' }

export interface ProjectSource {
  projects(): Promise<HostProject[]>
  threadState(id: string): Promise<JobView['state']>
  library: Pick<LibraryClient, 'briefs' | 'ready' | 'thumbnail'>
}

export interface AppDeps {
  leads: Leads
  topics: Topics
  notes: Notes
  collector: Collector
  host: ProjectSource
  work: WorkTracker
  hosted: boolean
  read?: FeedReader
}

const revision = z.number().int().positive()
const Confirm = z.object({ projectId: ProjectId })
const Create = z.object({ title: z.string(), brief: z.string() })
const Update = z.object({
  revision,
  title: z.string().optional(),
  brief: z.string().optional(),
  kind: z.enum(TOPIC_KINDS).optional(),
})
const Revise = z.object({ revision, base: z.string(), outline: z.record(z.string(), z.unknown()), select: z.boolean() })
const Select = z.object({ revision, outline: z.string() })
const Supplement = z.object({
  outline: z.string(),
  text: z.string().max(12_000).default(''),
  assets: z.array(z.string()).max(SUPPLEMENT_ASSETS_LIMIT).default([]),
})
const Change = z.object({
  revision,
  text: z.string().optional(),
  scope: z.string().max(NOTE_LIMIT).nullable().optional(),
  note: z.string().max(NOTE_LIMIT).nullable().optional(),
  state: z.enum(['used', 'dropped', 'pending']).optional(),
})
const Source = z.object({ name: z.string().trim().max(60), url: z.string().trim().max(2000) })
const Sources = z.object({ ids: z.array(z.string()).max(200), enabled: z.boolean() })
const NewJob = z.object({
  kind: z.enum(JOB_KINDS),
  threadId: z.string().min(1).max(100),
  title: z.string().min(1).max(200),
  link: z
    .string()
    .regex(/^\/(?!\/)/)
    .max(4096),
})
const Folder = z.object({ dir: z.string().trim().min(1).max(4096) })

export function httpUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

const LINK = /https?:\/\/[^\s<>"'\uff0c\u3002\uff1b\u3001\uff09\u3011\u300b]+/

export async function assetKinds(library: Pick<LibraryClient, 'briefs'>, ids: readonly string[]) {
  const copy = copyOf(topicsCopy)
  const kinds = new Map<string, { kind: Extract<MaterialKind, 'image' | 'video'>; name: string }>()
  if (!ids.length) return kinds
  const found = await library.briefs(ids)
  if (!found.ok) throw new RefusedError('invalid', copy.assetsFailed(found.error ?? ''))
  for (const id of ids) {
    const asset = found.assets[id]
    if (!asset) throw new RefusedError('missing', copy.assetMissing(id))
    const kind = asset.mimeType.startsWith('image/') ? 'image' : asset.mimeType.startsWith('video/') ? 'video' : null
    if (!kind) throw new RefusedError('invalid', copy.assetKind(id))
    kinds.set(id, { kind, name: asset.name })
  }
  return kinds
}

export function createApp(deps: AppDeps) {
  const { leads, topics, notes, collector, host, work } = deps

  const named = async (projectId: string): Promise<{ topic: TopicView | null; projectName: string | null }> => {
    const project = (await host.projects()).find((each) => each.id === projectId)
    if (!project) return { topic: null, projectName: null }
    const projectName = project.title ?? project.name
    const topic = topics.view(projectId)
    return { topic: topic && { ...topic, projectName }, projectName }
  }

  const known = async (value: string) => {
    const id = ProjectId.safeParse(value)
    const project = id.success ? (await host.projects()).find((each) => each.id === id.data) : undefined
    if (!project) throw new RefusedError('missing', copyOf(appCopy).projectMissing)
    return project.id as string
  }

  const write = async (value: string, run: (projectId: string) => void | Promise<void>): Promise<Response> => {
    let projectId = ''
    try {
      projectId = await known(value)
      await run(projectId)
      const { topic } = await named(projectId)
      if (!topic) throw new RefusedError('missing', copyOf(topicsCopy).topicMissing)
      return Response.json({ ok: true, value: topic } satisfies WriteResponse)
    } catch (error) {
      if (!(error instanceof RefusedError)) throw error
      const topic = projectId ? (await named(projectId).catch(() => null))?.topic : undefined
      return Response.json({
        ok: false,
        reason: error.reason,
        error: error.message,
        ...(topic === undefined ? {} : { topic }),
      } satisfies WriteResponse)
    }
  }

  const body = async <T extends z.ZodType>(raw: Request, schema: T): Promise<z.infer<T>> => {
    const parsed = schema.safeParse(await raw.json().catch(() => null))
    if (!parsed.success) throw new RefusedError('invalid', copyOf(appCopy).badRequest)
    return parsed.data
  }

  const leadsView = (): LeadsResponse => ({
    leads: leads.list(),
    sources: leads.sources(),
    run: leads.lastRun(collector.stage),
    unscreened: leads.unscreenedCount(),
  })

  const folders = async (): Promise<FoldersResponse> => ({ folders: await notes.folders() })

  const app = new Hono().basePath('/api')
  app.use(agentLanguageMiddleware)
  app.use(work.writes('/work'))
  app.onError((error, c) => {
    if (error instanceof RefusedError) return c.json({ ok: false, reason: error.reason, error: error.message })
    if (error instanceof NotesError) return c.json({ ok: false, reason: 'invalid', error: error.message })
    return c.json({ error: error.message }, 500)
  })

  return app
    .get('/health', (c) => c.json({ ok: true, name: 'topics' }))
    .get('/work', work.route())
    .post('/daily', (c) => c.json({ nextAt: collector.daily() } satisfies PluginDailyReply))
    .get('/leads', (c) => c.json(leadsView(), 200, NO_CACHE))
    .post('/leads/collect', (c) => {
      if (!leads.sources().some((source) => source.enabled))
        throw new RefusedError('invalid', copyOf(appCopy).noSources)
      collector.collect(true)
      return c.json({ ok: true })
    })
    .post('/leads/screen', (c) => {
      if (leads.unscreenedCount()) collector.screen()
      return c.json({ ok: true })
    })
    .post('/leads/:id/confirm', async (c) => {
      const { projectId } = await body(c.req.raw, Confirm)
      const confirmed = topics.confirmLead(c.req.param('id'), await known(projectId))
      return c.json({ ok: true, value: confirmed })
    })
    .post('/leads/:id/:action{skip|restore}', (c) => {
      if (!leads.skip(c.req.param('id'), c.req.param('action') === 'skip'))
        throw new RefusedError('stale', copyOf(topicsCopy).stale)
      return c.json({ ok: true })
    })
    .post('/sources', async (c) => {
      const copy = copyOf(appCopy)
      const { name, url } = await body(c.req.raw, Source)
      const href = httpUrl(url)
      if (!href) throw new RefusedError('invalid', copy.badUrl)
      if (leads.sources().some((source) => source.url === href)) throw new RefusedError('taken', copy.sourceTaken)
      try {
        await (deps.read ?? readFeed)(href)
      } catch (error) {
        throw new RefusedError('invalid', (error as Error).message)
      }
      if (!leads.addSource(name || new URL(href).hostname, href)) throw new RefusedError('taken', copy.sourceTaken)
      return c.json({ ok: true })
    })
    .post('/sources/enable', async (c) => {
      const { ids, enabled } = await body(c.req.raw, Sources)
      leads.enable(ids, enabled)
      return c.json({ ok: true })
    })
    .delete('/sources/:id', (c) => {
      if (!leads.removeSource(c.req.param('id'))) throw new RefusedError('missing', copyOf(appCopy).sourceMissing)
      return c.json({ ok: true })
    })
    .get('/topics', async (c) => {
      let projects: HostProject[] = []
      let projectsError: string | null = null
      try {
        projects = await host.projects()
      } catch (error) {
        projectsError = (error as Error).message
      }
      const names = new Map<string, string>(projects.map((project) => [project.id, project.title ?? project.name]))
      return c.json(
        {
          topics: topics.list().flatMap((topic) => {
            const projectName = names.get(topic.projectId)
            return projectName === undefined ? [] : [{ ...topic, projectName }]
          }),
          projects: [...names].map(([id, name]) => ({ id, name, taken: topics.has(id) })),
          projectsError,
        } satisfies TopicsResponse,
        200,
        NO_CACHE,
      )
    })
    .get('/topics/:project', async (c) =>
      c.json((await named(c.req.param('project'))) satisfies TopicResponse, 200, NO_CACHE),
    )
    .post('/topics/:project', async (c) => {
      const { title, brief } = await body(c.req.raw, Create)
      return write(c.req.param('project'), (id) => topics.create(id, title, brief))
    })
    .patch('/topics/:project', async (c) => {
      const { revision: expected, ...change } = await body(c.req.raw, Update)
      return write(c.req.param('project'), (id) => topics.update(id, expected, change))
    })
    .post('/topics/:project/outlines', async (c) => {
      const input = await body(c.req.raw, Revise)
      return write(c.req.param('project'), (id) => {
        topics.reviseOutline(id, input.revision, input.base, input.outline, 'owner', input.select)
      })
    })
    .post('/topics/:project/select', async (c) => {
      const input = await body(c.req.raw, Select)
      return write(c.req.param('project'), (id) => topics.select(id, input.revision, input.outline))
    })
    .post('/topics/:project/supplements', async (c) => {
      const input = await body(c.req.raw, Supplement)
      return write(c.req.param('project'), async (id) => {
        const text = input.text.trim()
        const assets = [...new Set(input.assets)]
        if (!text && !assets.length) throw new RefusedError('invalid', copyOf(appCopy).supplementEmpty)
        topics.requireSelected(id, input.outline)
        const kinds = await assetKinds(host.library, assets)
        const base = { origin: 'supplement', state: 'pending', text: '', by: 'owner' } as const
        const found = LINK.exec(text)?.[0]
        const url = found ? httpUrl(found) : null
        const given: MaterialInput[] = assets.map((assetId) => ({
          ...base,
          kind: kinds.get(assetId)?.kind ?? 'image',
          given: [kinds.get(assetId)?.name, text].filter(Boolean).join('\n'),
          assetId,
        }))
        topics.addMaterials(
          id,
          input.outline,
          given.length ? given : [{ ...base, kind: url ? 'link' : 'text', given: text, url }],
        )
      })
    })
    .patch('/topics/:project/materials/:id', async (c) => {
      const { revision: expected, ...change } = await body(c.req.raw, Change)
      return write(c.req.param('project'), (id) =>
        topics.changeMaterial(id, c.req.param('id'), expected, change, 'owner'),
      )
    })
    .get('/topics/:project/jobs', async (c) => {
      const jobs = topics.jobs(c.req.param('project'))
      return c.json(
        {
          jobs: await Promise.all(jobs.map(async (job) => ({ ...job, state: await host.threadState(job.threadId) }))),
        } satisfies JobsResponse,
        200,
        NO_CACHE,
      )
    })
    .post('/topics/:project/jobs', async (c) => {
      const job = await body(c.req.raw, NewJob)
      return write(c.req.param('project'), (id) => topics.setJob(id, job))
    })
    .get('/folders', async (c) => c.json(await folders(), 200, NO_CACHE))
    .post('/folders', async (c) => {
      await notes.add((await body(c.req.raw, Folder)).dir)
      return c.json({ ok: true })
    })
    .post('/folders/remove', async (c) => {
      notes.remove((await body(c.req.raw, Folder)).dir)
      return c.json({ ok: true })
    })
    .get('/library', async (c) => c.json(await host.library.ready(), 200, NO_CACHE))
    .get('/library/:id/thumbnail', (c) => host.library.thumbnail(c.req.param('id'), true))
    .get('/brief', async (c) => {
      const given = ProjectId.safeParse(c.req.query('project'))
      if (!given.success) return c.json({ error: copyOf(appCopy).badRequest }, 400)
      const own = c.req.header(PLUGIN_PROJECT_HEADER)
      if (c.req.header(PLUGIN_CALLER_HEADER) && own && own !== given.data)
        return c.json({ error: copyOf(appCopy).otherProject }, 403)
      const accessible = (await host.projects()).some((project) => project.id === given.data)
      return c.json({ brief: accessible ? topics.brief(given.data) : null } satisfies TopicBriefResponse, 200, NO_CACHE)
    })
    .post(
      '/project-delete',
      projectDeleteRoute(({ projectId, action, prepareOnly }) => {
        if (prepareOnly) return { blocked: null, deletes: [], keeps: [], failures: [] }
        const copy = copyOf(appCopy)
        const counts = topics.counts(projectId)
        const report = {
          blocked: null,
          deletes: topics.has(projectId) ? [{ text: copy.deletes(counts.outlines, counts.materials), items: [] }] : [],
          keeps: [],
          failures: [],
        }
        if (action === 'apply') topics.removeProject(projectId)
        return report
      }),
    )
    .post('/host-events', async (c) => {
      if (!deps.hosted) return c.json({ error: copyOf(appCopy).badRequest }, 404)
      const event = HostEvent.safeParse(await c.req.json().catch(() => null))
      if (!event.success) return c.json({ error: copyOf(appCopy).badRequest }, 400)
      if (event.data.type === LANGUAGE_CHANGED_EVENT) setAmbientLanguage(event.data.language)
      return c.json({ ok: true })
    })
}
