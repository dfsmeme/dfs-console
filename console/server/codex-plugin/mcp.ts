import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { copyOf, setAmbientLanguage } from '@dfs/contracts'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js'
import { PANEL_VIEWS, PROJECT_VIEWS } from '../../shared/codex-panel.ts'
import { codexToolsText } from '../agent-text/codex-plugin/tools.ts'
import { type ControlReply, type ControlTarget, callControl } from '../control-socket.ts'
import { codexPanelCopy } from '../copy/codex-panel.ts'
import { codexPluginCopy } from '../copy/codex-plugin.ts'
import { sha256 } from '../hash.ts'
import { askLink } from './ask.ts'
import type { Asleep, StoppedReason } from './background.ts'
import { WORKBENCH_ACTION, WORKBENCH_LINK_ACTION, WorkbenchPath, type WorkbenchState } from './control.ts'
import { hostDir } from './host-dir.ts'
import {
  CONNECT_TOOL,
  LINK_TOOL,
  OPEN_BROWSER_TOOL,
  START_TOOL,
  WORKBENCH_ICON,
  workbenchPage,
  workbenchPageMeta,
} from './page.ts'
import { pageTools } from './page-tools.ts'
import { PANEL_ACTION } from './panel.ts'
import { appOnly, type CodexBackend, callerOf, type ToolContext, type ToolModule } from './tool-module.ts'
import { videoTools } from './video-tools.ts'

export const OPEN_TOOL = 'open_workbench'
const RESOURCE_PREFIX = 'ui://dfs-console/workbench-'
const PAGE_MIME = 'text/html;profile=mcp-app'
const ASK_TIMEOUT_MS = 10 * 60_000
const PANEL_TIMEOUT_MS = 90_000
const MODULES: readonly ToolModule[] = [videoTools, pageTools]

export type Workbench =
  | ({ state: 'ready' } & WorkbenchState)
  | { state: 'stopped'; embedOrigin: string | null; reason?: StoppedReason; message?: string }
  | { state: 'outdated' }
  | { state: 'failed'; message: string }

export interface WorkbenchLink {
  read: () => Promise<Workbench>
  ensure: () => Promise<Workbench>
  link: (kind: 'embed' | 'browser', path: string) => Promise<string | null>
  start: () => Promise<void>
  openBrowser: (url: string) => Promise<boolean>
  panel: (request: Record<string, unknown>) => Promise<unknown>
}

function lastOrigin(file: string) {
  try {
    const url = new URL(readFileSync(file, 'utf8').trim())
    return url.protocol === 'https:' ? url.origin : null
  } catch {
    return null
  }
}

function rememberOrigin(file: string, origin: string | null) {
  if (lastOrigin(file) === origin) return
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    writeFileSync(file, origin ?? '', { mode: 0o600 })
  } catch {}
}

function problemOf(reply: Extract<ControlReply<unknown>, { ok: false }>, originFile: string): Workbench {
  if (reply.reason === 'absent') return { state: 'stopped', embedOrigin: lastOrigin(originFile) }
  return reply.message === 'not found' ? { state: 'outdated' } : { state: 'failed', message: reply.message }
}

export function controlLink(
  target: ControlTarget,
  originFile: string,
  actions: Pick<WorkbenchLink, 'start' | 'openBrowser'> & { wake: () => Promise<Asleep | null> },
): WorkbenchLink {
  const { wake, ...rest } = actions
  const read = async (): Promise<Workbench> => {
    const reply = await callControl<WorkbenchState>(target, `/${WORKBENCH_ACTION}`)
    if (!reply.ok) return problemOf(reply, originFile)
    rememberOrigin(originFile, reply.value.embedOrigin)
    return { state: 'ready', ...reply.value }
  }
  return {
    ...rest,
    read,
    ensure: async () => {
      const workbench = await read()
      if (workbench.state !== 'stopped') return workbench
      const asleep = await wake()
      return asleep ? { ...workbench, ...asleep } : read()
    },
    link: async (kind, path) => {
      const reply = await callControl<{ url: string | null }>(target, `/${WORKBENCH_LINK_ACTION}`, {
        body: { kind, path },
      })
      if (!reply.ok) throw new Error(copyOf(codexPluginCopy).failed(reply.message))
      return reply.value.url
    },
    panel: async (body) => {
      const reply = await callControl(target, `/${PANEL_ACTION}`, { body, timeoutMs: PANEL_TIMEOUT_MS })
      if (reply.ok) return reply.value
      throw new Error(reply.message === 'not found' ? copyOf(codexPluginCopy).outdated : reply.message)
    },
  }
}

const pathInput = { type: 'object' as const, properties: { path: { type: 'string' } } }
const linkInput = {
  type: 'object' as const,
  properties: { ...pathInput.properties, kind: { type: 'string', enum: ['browser', 'embed'] } },
}
const ICONS = [{ src: WORKBENCH_ICON, mimeType: 'image/svg+xml', sizes: ['any'] }]
const APP_ONLY = { ui: { visibility: ['app'] } }

function embedOriginOf(workbench: Workbench) {
  return 'embedOrigin' in workbench ? workbench.embedOrigin : null
}

export function resourceUri(origin: string | null) {
  return RESOURCE_PREFIX + sha256(workbenchPage(origin)).slice(0, 16)
}

function toolList(origin: string | null) {
  const copy = copyOf(codexPluginCopy)
  return [
    {
      name: OPEN_TOOL,
      title: copy.title,
      description: copy.openTool,
      icons: ICONS,
      inputSchema: {
        type: 'object' as const,
        properties: {
          project: { type: 'string', description: copy.projectArg },
          view: { type: 'string', enum: [...PANEL_VIEWS], description: copy.viewArg },
        },
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: {
        ui: { resourceUri: resourceUri(origin) },
        'openai/ui': { entrypoints: [{ type: 'global' }, { type: 'thread' }] },
      },
    },
    { name: CONNECT_TOOL, description: copy.connectTool, inputSchema: pathInput, _meta: APP_ONLY },
    { name: LINK_TOOL, description: copy.linkTool, inputSchema: linkInput, _meta: APP_ONLY },
    { name: OPEN_BROWSER_TOOL, description: copy.browserTool, inputSchema: pathInput, _meta: APP_ONLY },
    { name: START_TOOL, description: copy.startTool, inputSchema: pathInput, _meta: APP_ONLY },
    ...MODULES.flatMap((module) => module.tools()),
  ]
}

function describe(workbench: Workbench) {
  const copy = copyOf(codexPluginCopy)
  if (workbench.state === 'failed') return copy.failed(workbench.message)
  if (workbench.state === 'stopped' && workbench.reason) return copy.asleep[workbench.reason](workbench.message ?? '')
  if (workbench.state !== 'ready') return copy[workbench.state]
  const projects = workbench.projects.map((project) => `- ${project.name} (${project.id})`)
  return [copy.opened(workbench.name), ...(projects.length ? [copy.projects, ...projects] : [copy.noProjects])].join(
    '\n',
  )
}

function result(text: string, structuredContent: Record<string, unknown>) {
  return { content: [{ type: 'text' as const, text }], structuredContent }
}

async function openProject(project: string, { caller, backend }: ToolContext) {
  if (!caller.thread || !caller.call) return null
  const { bound } = await backend.projects(caller)
  if (bound.project === project) return null
  if (bound.origin !== null) return project
  await backend.bind(caller, project, { origin: 'opened' })
  return null
}

export function workbenchServer(
  link: WorkbenchLink,
  version: string,
  backend: CodexBackend,
  place: { cwd: string; host: Promise<string | null> } | null = null,
) {
  let listed: string | null = null
  const threads = new Set<string>()
  const talked = new Set<string>()
  const read = async (from = link.read) => {
    const workbench = await from()
    if (workbench.state === 'ready') setAmbientLanguage(workbench.language)
    return workbench
  }
  const ensure = async () => {
    const workbench = await read(link.ensure)
    const uri = resourceUri(embedOriginOf(workbench))
    if (workbench.state === 'ready' && listed !== null && uri !== listed) {
      listed = uri
      await server.sendToolListChanged()
    }
    return workbench
  }
  const connect = async () => {
    const workbench = await ensure()
    if (workbench.state !== 'ready') return result(describe(workbench), { ...workbench })
    return result('', {
      state: workbench.state,
      projects: workbench.projects,
      embedOrigin: workbench.embedOrigin,
    })
  }
  const server = new Server(
    { name: 'dfs-console', title: 'DFS Console', version, icons: ICONS },
    {
      capabilities: {
        tools: { listChanged: true },
        resources: {},
        experimental: Object.assign({}, ...MODULES.map((module) => module.capabilities?.() ?? {})),
      },
      instructions: copyOf(codexToolsText).instructions,
    },
  )
  const callerIn = async (meta: unknown) => {
    const { thread, call } = callerOf(meta, { cwd: null, own: false })
    if (thread) threads.add(thread)
    if (thread && call) talked.add(thread)
    const host = (await place?.host) ?? null
    const cwd = place && host !== null && place.cwd !== host && threads.size === 1 ? place.cwd : null
    return callerOf(meta, { cwd, own: thread !== null && (cwd !== null || talked.has(thread)) })
  }
  const context = async (meta: unknown, signal: AbortSignal): Promise<ToolContext> => ({
    caller: await callerIn(meta),
    backend,
    signal,
    workbench: ensure,
    panel: link.panel,
    ensure: async () => {
      const workbench = await ensure()
      if (workbench.state !== 'ready') throw new Error(describe(workbench))
      return workbench
    },
    ask: async (params) => {
      if (!server.getClientCapabilities()?.elicitation?.form) return null
      return server.elicitInput({ mode: 'form', ...params }, { signal, timeout: ASK_TIMEOUT_MS })
    },
  })
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const origin = embedOriginOf(await read())
    listed = resourceUri(origin)
    return { tools: toolList(origin) }
  })
  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [{ uri: resourceUri(embedOriginOf(await read())), name: 'DFS Console', mimeType: PAGE_MIME }],
  }))
  server.setRequestHandler(ReadResourceRequestSchema, async ({ params }) => {
    if (!params.uri.startsWith(RESOURCE_PREFIX)) throw new Error(params.uri)
    const origin = embedOriginOf(await read())
    return {
      contents: [
        {
          uri: params.uri,
          mimeType: PAGE_MIME,
          text: workbenchPage(origin),
          _meta: workbenchPageMeta(origin),
        },
      ],
    }
  })
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
    const args = params.arguments ?? {}
    try {
      const called = await context(params._meta, signal)
      if (called.caller.call && toolList(null).some((tool) => tool.name === params.name && appOnly(tool)))
        throw new Error(copyOf(codexToolsText).unknownTool(params.name))
      for (const module of MODULES) {
        const answer = await module.call(params.name, args, called)
        if (answer) return answer
      }
      if (params.name === OPEN_TOOL) {
        const workbench = await ensure()
        const project = typeof args.project === 'string' ? args.project : null
        const view = PANEL_VIEWS.find((known) => known === args.view)
        if (project && workbench.state === 'ready' && !workbench.projects.some(({ id }) => id === project))
          throw new Error(copyOf(codexPluginCopy).unknownProject(project))
        const wanted = project && workbench.state === 'ready' ? await openProject(project, called) : null
        const shown = wanted ? null : project
        return result([describe(workbench), wanted && copyOf(codexPluginCopy).askedSwitch].filter(Boolean).join('\n'), {
          state: workbench.state,
          path: shown ? `/p/${encodeURIComponent(shown)}` : view && !PROJECT_VIEWS.includes(view) ? `/g/${view}` : '/',
          ...(shown ? { project: shown } : {}),
          ...(wanted ? { wanted: { project: wanted, at: Date.now() } } : {}),
          ...(view ? { view } : {}),
          projects: workbench.state === 'ready' ? workbench.projects : [],
        })
      }
      const path = WorkbenchPath.parse(args.path ?? '/')
      if (params.name === CONNECT_TOOL) return await connect()
      if (params.name === LINK_TOOL) {
        if (args.kind === 'embed') return result('', { url: await link.link('embed', path) })
        const refusal = await askLink(called.ask)
        if (refusal) return { ...result(copyOf(codexPanelCopy)[refusal], { refused: true }), isError: true }
        return result('', { url: await link.link('browser', path) })
      }
      if (params.name === OPEN_BROWSER_TOOL) {
        const url = await link.link('browser', path)
        return result('', { opened: url !== null && (await link.openBrowser(url)) })
      }
      if (params.name === START_TOOL) {
        if ((await read()).state === 'stopped') await link.start()
        return await connect()
      }
      throw new Error(params.name)
    } catch (error) {
      return { content: [{ type: 'text' as const, text: (error as Error).message }], isError: true }
    }
  })
  return server
}

export async function serveWorkbench(link: WorkbenchLink, version: string, backend: CodexBackend) {
  const server = workbenchServer(link, version, backend, { cwd: process.cwd(), host: hostDir() })
  const closed = new Promise<void>((resolve) => {
    server.onclose = resolve
    process.stdin.once('end', resolve)
  })
  await server.connect(new StdioServerTransport())
  await closed
}
