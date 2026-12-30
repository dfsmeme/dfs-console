import { copyOf } from '@dfs/contracts'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { PANEL_DATA_VIEWS, PANEL_SCOPES, PANEL_TOOLS, type PanelProjects } from '../../shared/codex-panel.ts'
import { codexPanelCopy } from '../copy/codex-panel.ts'
import { askAccess, enough } from './ask.ts'
import type { ToolContext, ToolModule } from './tool-module.ts'
import type { CodexListing } from './tools.ts'

const Access = z.object({
  project: z.string().max(100),
  scope: z.enum(PANEL_SCOPES).nullable(),
  library: z.boolean().default(false),
})
const Bind = z.object({ project: z.string().max(100).nullable(), carry: z.boolean().default(false) })
const Create = z.object({ slug: z.string().max(200), title: z.string().max(1000).default('') })
const REQUESTS: Record<string, string> = {
  [PANEL_TOOLS.view]: 'view',
  [PANEL_TOOLS.change]: 'change',
  [PANEL_TOOLS.image]: 'image',
  [PANEL_TOOLS.media]: 'media',
  [PANEL_TOOLS.page]: 'page',
  [PANEL_TOOLS.fetch]: 'fetch',
  [PANEL_TOOLS.part]: 'part',
  [PANEL_TOOLS.events]: 'events',
  [PANEL_TOOLS.refs]: 'refs',
}

const text = { type: 'string' as const }
const count = { type: 'number' as const }
const maybe = { type: ['string', 'null'] }

function pageTool(
  name: string,
  description: string,
  properties: Record<string, object>,
  required: string[],
  annotations: Tool['annotations'],
): Tool {
  return {
    name,
    description,
    inputSchema: { type: 'object', properties, required },
    annotations: { openWorldHint: false, ...annotations },
    _meta: { ui: { visibility: ['app'] } },
  }
}

function tools(): Tool[] {
  const copy = copyOf(codexPanelCopy)
  const read = { readOnlyHint: true }
  const write = { readOnlyHint: false, destructiveHint: false }
  const project = { project: text }
  const plugin = { project: maybe, plugin: text }
  return [
    pageTool(PANEL_TOOLS.projects, copy.projectsTool, {}, [], read),
    pageTool(
      PANEL_TOOLS.access,
      copy.accessTool,
      { ...project, scope: { enum: [...PANEL_SCOPES, null] }, library: { type: 'boolean' } },
      ['project', 'scope'],
      { ...write, idempotentHint: true },
    ),
    pageTool(PANEL_TOOLS.bind, copy.bindTool, { project: maybe, carry: { type: 'boolean' } }, ['project'], {
      ...write,
      idempotentHint: true,
    }),
    pageTool(PANEL_TOOLS.create, copy.createTool, { slug: text, title: text }, ['slug'], write),
    pageTool(
      PANEL_TOOLS.view,
      copy.viewTool,
      {
        ...project,
        view: { enum: [...PANEL_DATA_VIEWS] },
        stamp: maybe,
      },
      ['project', 'view'],
      read,
    ),
    pageTool(
      PANEL_TOOLS.change,
      copy.changeTool,
      { ...project, change: { type: 'object' } },
      ['project', 'change'],
      write,
    ),
    pageTool(
      PANEL_TOOLS.image,
      copy.imageTool,
      { ...project, source: text, id: text, at: count },
      ['project', 'source'],
      read,
    ),
    pageTool(
      PANEL_TOOLS.media,
      copy.mediaTool,
      { ...project, source: text, id: text, offset: count },
      ['project', 'source', 'id', 'offset'],
      read,
    ),
    pageTool(PANEL_TOOLS.page, copy.pageTool, { ...plugin, stamp: maybe }, ['project', 'plugin'], read),
    pageTool(
      PANEL_TOOLS.fetch,
      copy.fetchTool,
      { ...plugin, method: text, path: text, headers: { type: 'object' }, body: maybe, parts: maybe },
      ['project', 'plugin', 'method', 'path'],
      write,
    ),
    pageTool(
      PANEL_TOOLS.part,
      copy.partTool,
      { parts: text, index: count, count, body: text },
      ['parts', 'index', 'count', 'body'],
      write,
    ),
    pageTool(
      PANEL_TOOLS.events,
      copy.eventsTool,
      { ...plugin, channel: maybe, close: { type: 'boolean' } },
      ['project', 'plugin'],
      read,
    ),
    pageTool(PANEL_TOOLS.refs, copy.refsTool, { project: maybe, refs: { type: 'array' } }, ['project', 'refs'], read),
  ]
}

const LISTS = new Set<string>([PANEL_TOOLS.projects, PANEL_TOOLS.access, PANEL_TOOLS.bind, PANEL_TOOLS.create])

const answer = (structuredContent: Record<string, unknown>): CallToolResult => ({ content: [], structuredContent })

async function call(name: string, args: Record<string, unknown>, context: ToolContext) {
  const request = REQUESTS[name]
  if (!request && !LISTS.has(name)) return null
  const { caller, backend } = context
  const workbench = await context.workbench()
  if (workbench.state !== 'ready') return answer({ workbench })
  if (request) {
    const reply = (await context.panel({ ...args, do: request })) as Record<string, unknown>
    return answer(request === 'view' ? { ...reply, thread: caller.thread } : reply)
  }
  const listed = (listing: CodexListing) =>
    answer({ ...listing, thread: caller.thread, grants: caller.thread !== null } satisfies PanelProjects)
  if (name === PANEL_TOOLS.projects) return listed(await backend.projects(caller))
  if (name === PANEL_TOOLS.create) return listed(await backend.create(caller, Create.parse(args)))
  if (name === PANEL_TOOLS.bind) {
    if (caller.thread === null) throw new Error(copyOf(codexPanelCopy).noConversation)
    const { project, carry } = Bind.parse(args)
    return listed(await backend.bind(caller, project, { carry }))
  }
  const { project, scope, library } = Access.parse(args)
  if (caller.thread === null) throw new Error(copyOf(codexPanelCopy).noThread)
  if (!scope) return listed(await backend.revoke(caller, project))
  const { projects, own } = await backend.projects(caller)
  if (!own) throw new Error(copyOf(codexPanelCopy).draft)
  const chosen = projects.find(({ id }) => id === project)
  if (!chosen) throw new Error(copyOf(codexPanelCopy).noProject)
  const wanted = { scope, library }
  if (enough(chosen.access, wanted)) return listed(await backend.grant(caller, project, wanted))
  const agreed = await askAccess(context.ask, projects, chosen, wanted)
  if (typeof agreed === 'string') throw new Error(copyOf(codexPanelCopy)[agreed])
  return listed(await backend.grant(caller, project, agreed.access))
}

export const pageTools: ToolModule = { tools, call }
