import { copyOf } from '@dfs/contracts'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import {
  PANEL_SCOPES,
  PANEL_TOOLS,
  PANEL_VIEWS,
  type PanelProject,
  type PanelProjects,
} from '../../shared/codex-panel.ts'
import { codexPanelCopy } from '../copy/codex-panel.ts'
import { askAccess, enough } from './ask.ts'
import type { ToolContext, ToolModule } from './tool-module.ts'

const Access = z.object({
  project: z.string().max(100),
  scope: z.enum(PANEL_SCOPES).nullable(),
  library: z.boolean().default(false),
})
const REQUESTS: Record<string, 'view' | 'change' | 'image' | 'media'> = {
  [PANEL_TOOLS.view]: 'view',
  [PANEL_TOOLS.change]: 'change',
  [PANEL_TOOLS.image]: 'image',
  [PANEL_TOOLS.media]: 'media',
}

const text = { type: 'string' as const }
const count = { type: 'number' as const }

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
  const project = { project: text }
  return [
    pageTool(PANEL_TOOLS.projects, copy.projectsTool, {}, [], read),
    pageTool(
      PANEL_TOOLS.access,
      copy.accessTool,
      { ...project, scope: { enum: [...PANEL_SCOPES, null] }, library: { type: 'boolean' } },
      ['project', 'scope'],
      { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    ),
    pageTool(
      PANEL_TOOLS.view,
      copy.viewTool,
      {
        ...project,
        view: { enum: [...PANEL_VIEWS] },
        stamp: { type: ['string', 'null'] },
        query: text,
        kind: text,
        mine: { type: 'boolean' },
        offset: count,
      },
      ['project', 'view'],
      read,
    ),
    pageTool(PANEL_TOOLS.change, copy.changeTool, { ...project, change: { type: 'object' } }, ['project', 'change'], {
      readOnlyHint: false,
      destructiveHint: false,
    }),
    pageTool(
      PANEL_TOOLS.image,
      copy.imageTool,
      { ...project, source: text, id: text, at: count, large: { type: 'boolean' } },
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
  ]
}

const answer = (structuredContent: Record<string, unknown>): CallToolResult => ({ content: [], structuredContent })

async function call(name: string, args: Record<string, unknown>, context: ToolContext) {
  const request = REQUESTS[name]
  if (!request && name !== PANEL_TOOLS.projects && name !== PANEL_TOOLS.access) return null
  const { caller, backend } = context
  const workbench = await context.workbench()
  if (workbench.state !== 'ready') return answer({ workbench })
  if (request) {
    const reply = (await context.panel({ ...args, do: request })) as Record<string, unknown>
    return answer(request === 'view' ? { ...reply, thread: caller.thread } : reply)
  }
  const listed = (projects: PanelProject[]) =>
    answer({ projects, thread: caller.thread, grants: caller.thread !== null } satisfies PanelProjects)
  if (name === PANEL_TOOLS.projects) return listed(await backend.projects(caller))
  const { project, scope, library } = Access.parse(args)
  if (caller.thread === null) throw new Error(copyOf(codexPanelCopy).noThread)
  if (!scope) return listed(await backend.revoke(caller, project))
  const projects = await backend.projects(caller)
  const chosen = projects.find(({ id }) => id === project)
  if (!chosen) throw new Error(copyOf(codexPanelCopy).noProject)
  const wanted = { scope, library }
  if (enough(chosen.access, wanted)) return listed(await backend.grant(caller, project, wanted))
  const agreed = await askAccess(context.ask, projects, chosen, wanted)
  if (typeof agreed === 'string') throw new Error(copyOf(codexPanelCopy)[agreed])
  return listed(await backend.grant(caller, project, agreed.access))
}

export const pageTools: ToolModule = { tools, call }
