import { ambientLanguage, copyOf } from '@dfs/contracts'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { codexToolsText } from '../agent-text/codex-plugin/tools.ts'
import { ACCESS_SCOPES, CODEX_TOOLS } from './allowed.ts'
import { askAccess, enough } from './ask.ts'
import catalog from './catalog.json' with { type: 'json' }
import type { ToolContext, ToolModule } from './tool-module.ts'
import type { CodexProject } from './tools.ts'

export const GET_GUIDE = 'get_guide'
export const LIST_PROJECTS = 'list_projects'
export const USE_PROJECT = 'use_project'
export const RELEASE_PROJECT = 'release_project'
export const LIST_CHANGES = 'list_changes'
export const UNDO_CHANGE = 'undo_change'

type Schema = { type: 'object'; properties?: Record<string, object>; required?: string[] }
interface Listed {
  title?: string
  description?: string
  inputSchema: Schema
  annotations: Record<string, unknown>
}

const say = () => copyOf(codexToolsText)
const text = (value: string): CallToolResult => ({ content: [{ type: 'text', text: value }] })
const LOCAL = { openWorldHint: false }
const WRITE = { ...LOCAL, readOnlyHint: false, destructiveHint: false }
const READ = { ...LOCAL, readOnlyHint: true, destructiveHint: false, idempotentHint: true }

function ownTools(): Tool[] {
  const copy = say()
  const project = { type: 'string', description: copy.project }
  const tool = (
    name: string,
    title: string,
    description: string,
    properties: Record<string, object>,
    required: string[],
    annotations: Record<string, unknown>,
  ): Tool => ({
    name,
    title,
    description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
    annotations: { title, ...annotations },
  })
  return [
    tool(
      GET_GUIDE,
      copy.titles.getGuide,
      copy.getGuide,
      {
        topic: { type: 'string', description: copy.guideTopic },
        project: { type: 'string', description: copy.guideProject },
      },
      [],
      READ,
    ),
    tool(LIST_PROJECTS, copy.titles.listProjects, copy.listProjects, {}, [], READ),
    tool(
      USE_PROJECT,
      copy.titles.useProject,
      copy.useProject,
      {
        project: { type: 'string', description: copy.askedProject },
        access: { type: 'string', enum: [...ACCESS_SCOPES], description: copy.access },
        library: { type: 'boolean', description: copy.library },
      },
      ['access'],
      { ...WRITE, idempotentHint: true },
    ),
    tool(RELEASE_PROJECT, copy.titles.releaseProject, copy.releaseProject, { project }, ['project'], {
      ...WRITE,
      idempotentHint: true,
    }),
    tool(LIST_CHANGES, copy.titles.listChanges, copy.listChanges, { project }, ['project'], READ),
    tool(
      UNDO_CHANGE,
      copy.titles.undoChange,
      copy.undoChange,
      { project, change: { type: 'string', description: copy.change } },
      ['project'],
      WRITE,
    ),
  ]
}

function pluginTools(): Tool[] {
  const copy = say()
  const listed = catalog[ambientLanguage()] as unknown as Record<string, Listed>
  const descriptions: Record<string, string> = {
    find_assets: copy.findAssets,
    get_topic: copy.getTopic,
  }
  return Object.entries(CODEX_TOOLS).map(([name, { writes, undo }]) => {
    const found = listed[name]
    if (!found) throw new Error(name)
    const { title, inputSchema, annotations } = found
    const { project: _project, machine: _machine, purpose: _purpose, ...own } = inputSchema.properties ?? {}
    return {
      name,
      ...(title ? { title } : {}),
      description: descriptions[name] ?? found.description ?? '',
      inputSchema: {
        ...inputSchema,
        properties: {
          project: { type: 'string', description: copy.project },
          ...own,
          ...(name === 'find_assets'
            ? { scope: { type: 'string', enum: ['project', 'library'], description: copy.assetScope } }
            : {}),
          ...(writes ? { request_id: { type: 'string', maxLength: 200, description: copy.requestId } } : {}),
        },
        required: ['project', ...(inputSchema.required ?? [])],
      },
      annotations: { ...annotations, ...(undo === 'files' ? { destructiveHint: false } : {}) },
    }
  })
}

const Named = z.object({ project: z.string().min(1) })
const Guide = z.object({ topic: z.string().min(1).optional(), project: z.string().min(1).nullish() })
const Wanted = z.object({
  project: z.string().optional(),
  access: z.enum(ACCESS_SCOPES),
  library: z.boolean().default(false),
})

const LATER_EDITS = ['keep', 'overwrite'] as const

function described(project: CodexProject, current: string | null) {
  const copy = say()
  const access = project.access ? copy.accessLine(project.access.scope, project.access.library) : copy.accessNone
  return `- ${project.name} | ${project.id} | ${access}${project.id === current ? ` | ${copy.currentMark}` : ''}`
}

async function askForProject(args: Record<string, unknown>, { caller, backend, ask }: ToolContext) {
  const copy = say()
  const wanted = Wanted.parse(args)
  if (!caller.thread) throw new Error(copy.noThread)
  const { projects, bound } = await backend.projects(caller)
  if (!projects.length) throw new Error(copy.none)
  const chosen = wanted.project ? projects.find(({ id }) => id === wanted.project) : undefined
  if (wanted.project && !chosen) throw new Error(copy.noProject(wanted.project))
  const access = { scope: wanted.access, library: wanted.library }
  const current = chosen?.access
  const settled = access.scope === 'read' || chosen?.id === bound.project
  if (chosen && current && settled && enough(current, access))
    return text(copy.granted(chosen.name, chosen.id, current.scope, current.library))
  const other = projects.find(({ id }) => id === bound.project && id !== chosen?.id)
  const agreed = await askAccess(ask, projects, chosen, access, other?.name)
  if (typeof agreed === 'string') throw new Error(agreed === 'declined' ? copy.declined : copy.cannotAsk)
  const { project } = agreed
  await backend.grant(caller, project.id, agreed.access)
  return text(copy.granted(project.name, project.id, agreed.access.scope, agreed.access.library))
}

async function undoChange(args: Record<string, unknown>, { caller, backend, ask }: ToolContext) {
  const copy = say()
  const { project, change } = Named.extend({ change: z.string().optional() }).parse(args)
  let undone = await backend.undo(caller, project, change ?? null, false)
  if (undone.state === 'confirm') {
    const message = copy.undoAsk(undone.items.map((item) => `- ${item}`).join('\n'))
    const answer = await ask({
      message,
      requestedSchema: {
        type: 'object',
        properties: {
          later: {
            type: 'string',
            title: copy.fieldLater,
            oneOf: LATER_EDITS.map((choice) => ({ const: choice, title: copy.laterEdits[choice] })),
          },
        },
        required: ['later'],
      },
    })
    if (answer?.action !== 'accept' || answer.content?.later !== 'overwrite') throw new Error(copy.undoDeclined)
    undone = await backend.undo(caller, project, change ?? null, true)
  }
  if (undone.state !== 'undone') throw new Error(copy.undoDeclined)
  return text(copy.undone(undone.what))
}

async function runTool(name: string, args: Record<string, unknown>, context: ToolContext) {
  const { caller, backend, signal } = context
  if (name === USE_PROJECT) return askForProject(args, context)
  if (name === UNDO_CHANGE) return undoChange(args, context)
  if (name === LIST_PROJECTS) {
    const { projects, bound } = await backend.projects(caller)
    return text(projects.length ? projects.map((project) => described(project, bound.project)).join('\n') : say().none)
  }
  if (name === GET_GUIDE) {
    const { topic, project } = Guide.parse(args)
    return text(await backend.guide(caller, topic, project ?? null))
  }
  const { project } = Named.parse(args)
  if (name === RELEASE_PROJECT) {
    const { projects } = await backend.revoke(caller, project)
    const found = projects.find(({ id }) => id === project)
    return text(say().released(found?.name ?? project))
  }
  if (name === LIST_CHANGES) {
    const changes = await backend.changes(caller, project)
    const line = ({ id, tool, subject, files, at, undone }: (typeof changes)[number]) =>
      [id, tool, subject, files.join(', '), new Date(at).toISOString(), undone ? say().undoneMark : null]
        .filter(Boolean)
        .join(' | ')
    return text(changes.length ? changes.map(line).join('\n') : say().noChanges)
  }
  const { project: _project, request_id, ...input } = args
  return backend.tool(caller, project, name, input, {
    requestId: typeof request_id === 'string' && request_id ? request_id : null,
    signal,
  })
}

const OWN = new Set([GET_GUIDE, LIST_PROJECTS, USE_PROJECT, RELEASE_PROJECT, LIST_CHANGES, UNDO_CHANGE])

export const videoTools: ToolModule = {
  tools: () => [...ownTools(), ...pluginTools()],
  call: async (name, args, context) => {
    if (!OWN.has(name) && !Object.hasOwn(CODEX_TOOLS, name)) return null
    await context.ensure()
    return runTool(name, args, context)
  },
}
