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
import { type ControlReply, type ControlTarget, callControl } from '../control-socket.ts'
import { codexPluginCopy } from '../copy/codex-plugin.ts'
import { sha256 } from '../hash.ts'
import { WORKBENCH_ACTION, WORKBENCH_LINK_ACTION, WorkbenchPath, type WorkbenchState } from './control.ts'
import { CONNECT_TOOL, LINK_TOOL, OPEN_BROWSER_TOOL, START_TOOL, WORKBENCH_ICON, workbenchPage } from './page.ts'

export const OPEN_TOOL = 'open_workbench'
const RESOURCE_PREFIX = 'ui://dfs-console/workbench-'
const PAGE_MIME = 'text/html;profile=mcp-app'

export type Workbench =
  | ({ state: 'ready' } & WorkbenchState)
  | { state: 'stopped'; embedOrigin: string | null }
  | { state: 'outdated' }
  | { state: 'failed'; message: string }

export interface WorkbenchLink {
  read: () => Promise<Workbench>
  link: (kind: 'embed' | 'browser', path: string) => Promise<string | null>
  start: () => Promise<void>
  openBrowser: (url: string) => Promise<boolean>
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
  actions: Pick<WorkbenchLink, 'start' | 'openBrowser'>,
): WorkbenchLink {
  return {
    ...actions,
    read: async () => {
      const reply = await callControl<WorkbenchState>(target, `/${WORKBENCH_ACTION}`)
      if (!reply.ok) return problemOf(reply, originFile)
      rememberOrigin(originFile, reply.value.embedOrigin)
      return { state: 'ready', ...reply.value }
    },
    link: async (kind, path) => {
      const reply = await callControl<{ url: string | null }>(target, `/${WORKBENCH_LINK_ACTION}`, {
        body: { kind, path },
      })
      if (!reply.ok) throw new Error(copyOf(codexPluginCopy).failed(reply.message))
      return reply.value.url
    },
  }
}

const pathInput = { type: 'object' as const, properties: { path: { type: 'string' } } }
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
        properties: { project: { type: 'string', description: copy.projectArg } },
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: {
        ui: { resourceUri: resourceUri(origin) },
        'openai/ui': { entrypoints: [{ type: 'global' }, { type: 'thread' }] },
      },
    },
    { name: CONNECT_TOOL, description: copy.connectTool, inputSchema: pathInput, _meta: APP_ONLY },
    { name: LINK_TOOL, description: copy.linkTool, inputSchema: pathInput, _meta: APP_ONLY },
    { name: OPEN_BROWSER_TOOL, description: copy.browserTool, inputSchema: pathInput, _meta: APP_ONLY },
    { name: START_TOOL, description: copy.startTool, inputSchema: pathInput, _meta: APP_ONLY },
  ]
}

function describe(workbench: Workbench) {
  const copy = copyOf(codexPluginCopy)
  if (workbench.state === 'failed') return copy.failed(workbench.message)
  if (workbench.state !== 'ready') return copy[workbench.state]
  const projects = workbench.projects.map((project) => `- ${project.name} (${project.id})`)
  return [copy.opened(workbench.name), ...(projects.length ? [copy.projects, ...projects] : [copy.noProjects])].join(
    '\n',
  )
}

function result(text: string, structuredContent: Record<string, unknown>) {
  return { content: [{ type: 'text' as const, text }], structuredContent }
}

export function workbenchServer(link: WorkbenchLink, version: string) {
  let listed: string | null = null
  const read = async () => {
    const workbench = await link.read()
    if (workbench.state === 'ready') setAmbientLanguage(workbench.language)
    return workbench
  }
  const readAndNotify = async () => {
    const workbench = await read()
    const uri = resourceUri(embedOriginOf(workbench))
    if (workbench.state === 'ready' && listed !== null && uri !== listed) {
      listed = uri
      await server.sendToolListChanged()
    }
    return workbench
  }
  const connect = async (path: string) => {
    const workbench = await readAndNotify()
    if (workbench.state !== 'ready') return result(describe(workbench), { ...workbench })
    return result('', {
      state: workbench.state,
      projects: workbench.projects,
      embedUrl: workbench.embedOrigin && (await link.link('embed', path)),
    })
  }
  const server = new Server(
    { name: 'dfs-console', title: 'DFS Console', version, icons: ICONS },
    { capabilities: { tools: { listChanged: true }, resources: {} } },
  )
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
          _meta: {
            ui: {
              csp: { frameDomains: origin ? [origin] : [] },
              permissions: { clipboardWrite: {} },
              prefersBorder: false,
            },
            'openai/ui': {
              availableDisplayModes: ['fullscreen'],
              ...(origin ? { permissions: { localNetwork: {}, loopbackNetwork: {} } } : {}),
            },
          },
        },
      ],
    }
  })
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const args = params.arguments ?? {}
    try {
      if (params.name === OPEN_TOOL) {
        const workbench = await readAndNotify()
        const project = typeof args.project === 'string' ? args.project : null
        if (project && workbench.state === 'ready' && !workbench.projects.some(({ id }) => id === project))
          throw new Error(copyOf(codexPluginCopy).unknownProject(project))
        return result(describe(workbench), {
          state: workbench.state,
          path: project ? `/p/${encodeURIComponent(project)}` : '/',
          projects: workbench.state === 'ready' ? workbench.projects : [],
        })
      }
      const path = WorkbenchPath.parse(args.path ?? '/')
      if (params.name === CONNECT_TOOL) return await connect(path)
      if (params.name === LINK_TOOL) return result('', { url: await link.link('browser', path) })
      if (params.name === OPEN_BROWSER_TOOL) {
        const url = await link.link('browser', path)
        return result('', { opened: url !== null && (await link.openBrowser(url)) })
      }
      if (params.name === START_TOOL) {
        if ((await read()).state === 'stopped') await link.start()
        return await connect(path)
      }
      throw new Error(params.name)
    } catch (error) {
      return { content: [{ type: 'text' as const, text: (error as Error).message }], isError: true }
    }
  })
  return server
}

export async function serveWorkbench(link: WorkbenchLink, version: string) {
  const server = workbenchServer(link, version)
  const closed = new Promise<void>((resolve) => {
    server.onclose = resolve
    process.stdin.once('end', resolve)
  })
  await server.connect(new StdioServerTransport())
  await closed
}
