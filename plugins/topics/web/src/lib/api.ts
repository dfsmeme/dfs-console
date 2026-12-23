import { appUrl } from '@dfs/ui/lib/app-url'
import { fetchThroughEvents } from '@dfs/ui/lib/event-requests'
import { getJson, readJson } from '@dfs/ui/lib/plugin-api'
import { pluginEvents } from '@dfs/ui/lib/plugin-events'
import { useCallback, useEffect, useState } from 'react'
import type {
  FoldersResponse,
  JobKind,
  JobsResponse,
  LeadsResponse,
  ServerEvent,
  TopicOutlineInput,
  TopicResponse,
  TopicsResponse,
  TopicView,
  WriteResponse,
} from '../../../shared/api'

const subscribe = pluginEvents<ServerEvent>()

export interface Loaded<T> {
  data: T | null
  error: string | null
  reload: () => void
}

export function useLoaded<T>(path: string | null, type: ServerEvent['type'] | null, everyMs: number | null = null) {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: string | null }>({
    path: null,
    data: null,
    error: null,
  })
  const [attempt, setAttempt] = useState(0)
  const reload = useCallback(() => setAttempt((count) => count + 1), [])
  useEffect(() => {
    if (path !== null && type) return subscribe((event) => event.type === type && reload())
  }, [path, type, reload])
  useEffect(() => {
    if (path === null || everyMs === null) return
    const timer = setInterval(reload, everyMs)
    return () => clearInterval(timer)
  }, [path, everyMs, reload])
  useEffect(() => {
    void attempt
    if (path === null) return
    const controller = new AbortController()
    getJson<T>(path, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ path, data, error: null })
      })
      .catch((error: Error) => {
        if (controller.signal.aborted) return
        setState((current) => ({ path, data: current.path === path ? current.data : null, error: error.message }))
      })
    return () => controller.abort()
  }, [path, attempt])
  const mine = state.path === path
  return { data: mine ? state.data : null, error: mine ? state.error : null, reload } satisfies Loaded<T>
}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetchThroughEvents(appUrl(path), {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return readJson<T>(res)
}

export class Refused extends Error {
  readonly reason: string
  constructor(reason: string, message: string) {
    super(message)
    this.reason = reason
  }
}

async function done(method: string, path: string, body?: unknown) {
  const reply = await send<{ ok: boolean; reason?: string; error?: string }>(method, path, body)
  if (!reply.ok) throw new Refused(reply.reason ?? '', reply.error ?? '')
}

const topicPath = (project: string, rest = '') => `api/topics/${encodeURIComponent(project)}${rest}`

export const useLeads = () => useLoaded<LeadsResponse>('api/leads', 'leads')
export const useTopics = () => useLoaded<TopicsResponse>('api/topics', 'topics')
export const useTopic = (project: string) => useLoaded<TopicResponse>(topicPath(project), 'topics')
export const useFolders = (shown: boolean) => useLoaded<FoldersResponse>(shown ? 'api/folders' : null, null)
export const useJobs = (project: string, busy: boolean) =>
  useLoaded<JobsResponse>(topicPath(project, '/jobs'), 'topics', busy ? 4000 : 20_000)
export const thumbnailUrl = (asset: string) => appUrl(`api/library/${encodeURIComponent(asset)}/thumbnail`)

export const collectNow = () => done('POST', 'api/leads/collect', {})
export const screenWaiting = () => done('POST', 'api/leads/screen', {})
export const confirmLead = (id: string, projectId: string) =>
  send<{ ok: boolean; error?: string; reason?: string; value?: { projectId: string; already: boolean } }>(
    'POST',
    `api/leads/${encodeURIComponent(id)}/confirm`,
    { projectId },
  ).then((reply) => {
    if (!reply.ok || !reply.value) throw new Refused(reply.reason ?? '', reply.error ?? '')
    return reply.value
  })
export const skipLead = (id: string, skipped: boolean) =>
  done('POST', `api/leads/${encodeURIComponent(id)}/${skipped ? 'skip' : 'restore'}`, {})
export const addSource = (name: string, url: string) => done('POST', 'api/sources', { name, url })
export const enableSources = (ids: readonly string[], enabled: boolean) =>
  done('POST', 'api/sources/enable', { ids, enabled })
export const removeSource = (id: string) => done('DELETE', `api/sources/${encodeURIComponent(id)}`)
export const addFolder = (dir: string) => done('POST', 'api/folders', { dir })
export const removeFolder = (dir: string) => done('POST', 'api/folders/remove', { dir })

async function topicWrite(method: string, path: string, body: unknown): Promise<TopicView> {
  const reply = await send<WriteResponse>(method, path, body)
  if (reply.ok) return reply.value
  throw new StaleOrRefused(reply.reason, reply.error, reply.topic ?? null)
}

export class StaleOrRefused extends Refused {
  readonly topic: TopicView | null
  constructor(reason: string, message: string, topic: TopicView | null) {
    super(reason, message)
    this.topic = topic
  }
}

export async function withLatest(
  topic: TopicView,
  run: (revision: number) => Promise<TopicView>,
  safe: (latest: TopicView) => boolean = () => true,
) {
  try {
    return await run(topic.revision)
  } catch (error) {
    if (!(error instanceof StaleOrRefused) || error.reason !== 'stale' || !error.topic || !safe(error.topic))
      throw error
    return run(error.topic.revision)
  }
}

export const createTopic = (project: string, title: string, brief: string) =>
  topicWrite('POST', topicPath(project), { title, brief })
export const saveTopic = (topic: TopicView, change: { title: string; brief: string }) =>
  withLatest(
    topic,
    (revision) => topicWrite('PATCH', topicPath(topic.projectId), { revision, ...change }),
    (latest) => latest.title === topic.title && latest.brief === topic.brief,
  )
export const reviseOutline = (topic: TopicView, base: string, outline: TopicOutlineInput, select: boolean) =>
  withLatest(topic, (revision) =>
    topicWrite('POST', topicPath(topic.projectId, '/outlines'), { revision, base, outline, select }),
  )
export const selectOutline = (topic: TopicView, outline: string) =>
  withLatest(topic, (revision) => topicWrite('POST', topicPath(topic.projectId, '/select'), { revision, outline }))
export const addSupplement = (topic: TopicView, text: string, assets: readonly string[]) =>
  topicWrite('POST', topicPath(topic.projectId, '/supplements'), { outline: topic.selected, text, assets })
export const changeMaterial = (project: string, id: string, change: Record<string, unknown>) =>
  topicWrite('PATCH', topicPath(project, `/materials/${encodeURIComponent(id)}`), change)
export const saveJob = (project: string, kind: JobKind, thread: { threadId: string; title: string; link: string }) =>
  topicWrite('POST', topicPath(project, '/jobs'), { kind, ...thread })
