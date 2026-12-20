import type { IncomingMessage, ServerResponse } from 'node:http'
import { copyOf, type Language } from '@dfs/contracts'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import {
  CallToolRequestSchema,
  type CallToolResult,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js'
import { MAX_SUBTASK_DEPTH, PERMISSION_MODES, PROVIDER_IDS, SUBTASK_ISOLATIONS } from '../../shared/api.ts'
import { orchestratorToolsText } from '../agent-text/orchestrator/tools.ts'
import type { Climbs } from '../climbs/climbs.ts'
import { callClimbTool, climbToolsFor } from '../climbs/mcp.ts'
import { toolTitlesCopy } from '../copy/tool-titles.ts'
import {
  ITEM_CHARS_DEFAULT,
  ITEM_CHARS_MAX,
  LIST_LIMIT_DEFAULT,
  LIST_LIMIT_MAX,
  type Orchestrator,
  READ_LIMIT_DEFAULT,
  READ_LIMIT_MAX,
  WAIT_DEFAULT_MS,
  WAIT_MAX_MS,
} from './orchestrator.ts'

export const CAPABILITIES = 'orchestrator_capabilities'
export const DELEGATE_TASK = 'delegate_task'
export const TASK_STATUS = 'task_status'
export const TASK_CANCEL = 'task_cancel'
export const THREAD_LIST = 'thread_list'
export const THREAD_READ = 'thread_read'
export const THREAD_SEND = 'thread_send'
export const THREAD_WAIT = 'thread_wait'
export const THREAD_INTERRUPT = 'thread_interrupt'
export const THREAD_LAUNCH = 'thread_launch'
export const THREAD_RENAME = 'thread_rename'
export const THREAD_ANSWER = 'thread_answer'

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const WRITES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
const STOPS = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }

function buildTools(language: Language): Tool[] {
  const t = orchestratorToolsText[language]
  const THREAD_ID = { type: 'string', description: t.shared.threadId }
  const TASK_ID = { type: 'string', description: t.shared.taskId }
  const TITLE = { type: 'string', description: t.shared.title }
  const PROVIDER = { type: 'string', enum: [...PROVIDER_IDS], description: t.shared.provider }
  const MODEL = { type: 'string', description: t.shared.model }
  const EFFORT = { type: ['string', 'null'], description: t.shared.effort }
  const PERMISSION = { type: 'string', enum: [...PERMISSION_MODES], description: t.shared.permissionMode }
  const PROJECT = { type: 'string', description: t.shared.projectId }
  return [
    {
      name: CAPABILITIES,
      title: t.capabilities.title,
      description: t.capabilities.description,
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { title: t.capabilities.title, ...READ_ONLY },
    },
    {
      name: DELEGATE_TASK,
      title: t.delegate.title,
      description: t.delegate.description(MAX_SUBTASK_DEPTH),
      inputSchema: {
        type: 'object',
        properties: {
          task: { type: 'string', description: t.delegate.task },
          isolation: { type: 'string', enum: [...SUBTASK_ISOLATIONS], description: t.delegate.isolation },
          title: TITLE,
          provider: PROVIDER,
          model: MODEL,
          effort: EFFORT,
          permissionMode: PERMISSION,
        },
        required: ['task'],
        additionalProperties: false,
      },
      annotations: { title: t.delegate.title, ...WRITES },
    },
    {
      name: TASK_STATUS,
      title: t.status.title,
      description: t.status.description,
      inputSchema: {
        type: 'object',
        properties: { taskId: TASK_ID, resultSeq: { type: 'integer', minimum: 1, description: t.status.resultSeq } },
        required: ['taskId'],
        additionalProperties: false,
      },
      annotations: { title: t.status.title, ...READ_ONLY },
    },
    {
      name: TASK_CANCEL,
      title: t.cancel.title,
      description: t.cancel.description,
      inputSchema: {
        type: 'object',
        properties: { taskId: TASK_ID },
        required: ['taskId'],
        additionalProperties: false,
      },
      annotations: { title: t.cancel.title, ...STOPS },
    },
    {
      name: THREAD_LIST,
      title: t.list.title,
      description: t.list.description,
      inputSchema: {
        type: 'object',
        properties: {
          projectId: PROJECT,
          allProjects: { type: 'boolean', description: t.list.allProjects },
          cursor: { type: 'integer', minimum: 0, description: t.list.cursor },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: LIST_LIMIT_MAX,
            description: t.list.limit(LIST_LIMIT_DEFAULT),
          },
        },
        additionalProperties: false,
      },
      annotations: { title: t.list.title, ...READ_ONLY },
    },
    {
      name: THREAD_READ,
      title: t.read.title,
      description: t.read.description,
      inputSchema: {
        type: 'object',
        properties: {
          threadId: THREAD_ID,
          view: { type: 'string', enum: ['messages', 'items'] },
          before: { type: 'integer', minimum: 0, description: t.read.before },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: READ_LIMIT_MAX,
            description: t.read.limit(READ_LIMIT_DEFAULT),
          },
          maxChars: {
            type: 'integer',
            minimum: 200,
            maximum: ITEM_CHARS_MAX,
            description: t.read.maxChars(ITEM_CHARS_DEFAULT),
          },
        },
        required: ['threadId'],
        additionalProperties: false,
      },
      annotations: { title: t.read.title, ...READ_ONLY },
    },
    {
      name: THREAD_SEND,
      title: t.send.title,
      description: t.send.description,
      inputSchema: {
        type: 'object',
        properties: {
          threadId: THREAD_ID,
          message: { type: 'string', description: t.send.message },
          mode: { type: 'string', enum: ['auto', 'steer', 'queue', 'restart'] },
        },
        required: ['threadId', 'message'],
        additionalProperties: false,
      },
      annotations: { title: t.send.title, ...WRITES },
    },
    {
      name: THREAD_WAIT,
      title: t.wait.title,
      description: t.wait.description(WAIT_DEFAULT_MS, WAIT_MAX_MS),
      inputSchema: {
        type: 'object',
        properties: {
          threadId: THREAD_ID,
          timeoutMs: { type: 'integer', minimum: 1000, maximum: WAIT_MAX_MS },
        },
        required: ['threadId'],
        additionalProperties: false,
      },
      annotations: { title: t.wait.title, ...READ_ONLY },
    },
    {
      name: THREAD_INTERRUPT,
      title: t.interrupt.title,
      description: t.interrupt.description,
      inputSchema: {
        type: 'object',
        properties: { threadId: THREAD_ID },
        required: ['threadId'],
        additionalProperties: false,
      },
      annotations: { title: t.interrupt.title, ...STOPS },
    },
    {
      name: THREAD_LAUNCH,
      title: t.launch.title,
      description: t.launch.description,
      inputSchema: {
        type: 'object',
        properties: {
          message: { type: 'string', description: t.launch.message },
          projectId: PROJECT,
          title: TITLE,
          provider: PROVIDER,
          model: MODEL,
          effort: EFFORT,
          permissionMode: PERMISSION,
        },
        required: ['message'],
        additionalProperties: false,
      },
      annotations: { title: t.launch.title, ...WRITES },
    },
    {
      name: THREAD_RENAME,
      title: t.rename.title,
      description: t.rename.description,
      inputSchema: {
        type: 'object',
        properties: { threadId: THREAD_ID, title: { type: 'string', description: t.rename.newTitle } },
        required: ['title'],
        additionalProperties: false,
      },
      annotations: { title: t.rename.title, ...WRITES },
    },
    {
      name: THREAD_ANSWER,
      title: t.answer.title,
      description: t.answer.description,
      inputSchema: {
        type: 'object',
        properties: {
          threadId: THREAD_ID,
          approvalId: { type: 'string' },
          answers: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                picked: { type: 'array', items: { type: 'string' } },
                other: { type: ['string', 'null'] },
              },
              additionalProperties: false,
            },
          },
        },
        required: ['threadId', 'answers'],
        additionalProperties: false,
      },
      annotations: { title: t.answer.title, ...WRITES },
    },
  ]
}

const TOOLS: Record<Language, Tool[]> = { zh: buildTools('zh'), en: buildTools('en') }

export function toolsFor(canDelegate: boolean, language: Language = 'zh') {
  const tools = TOOLS[language]
  return canDelegate ? tools : tools.filter((tool) => tool.name !== DELEGATE_TASK)
}

function errorResult(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

function json(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] }
}

type Fields = Record<string, unknown>

function text(fields: Fields, key: string) {
  const value = fields[key]
  return typeof value === 'string' ? value : undefined
}

function integer(fields: Fields, key: string) {
  const value = fields[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function effort(fields: Fields) {
  if (!('effort' in fields)) return {}
  const value = fields.effort
  return { effort: typeof value === 'string' ? value : null }
}

function choices(fields: Fields) {
  return {
    title: text(fields, 'title'),
    provider: text(fields, 'provider'),
    model: text(fields, 'model'),
    permissionMode: text(fields, 'permissionMode'),
    ...effort(fields),
  }
}

export async function callTool(
  orchestrator: Orchestrator,
  threadId: string,
  name: string,
  args: unknown,
  signal?: AbortSignal,
  climbs?: Climbs | null,
  language: Language = 'zh',
): Promise<CallToolResult> {
  const t = orchestratorToolsText[language]
  const fields = (args && typeof args === 'object' ? args : {}) as Fields
  const target = text(fields, 'threadId') ?? ''
  const taskId = text(fields, 'taskId') ?? ''
  try {
    if (climbs) {
      const handled = await callClimbTool(climbs, threadId, name, fields, language)
      if (handled) return handled
      if (climbs.roleOf(threadId)) return errorResult(t.climbOnly(name))
    }
    switch (name) {
      case CAPABILITIES:
        return json(await orchestrator.capabilities(threadId))
      case DELEGATE_TASK:
        return json(
          await orchestrator.delegate(threadId, {
            task: text(fields, 'task') ?? '',
            isolation: text(fields, 'isolation'),
            ...choices(fields),
          }),
        )
      case TASK_STATUS:
        return json(
          'resultSeq' in fields
            ? orchestrator.result(threadId, taskId, integer(fields, 'resultSeq') ?? 0)
            : await orchestrator.status(threadId, taskId),
        )
      case TASK_CANCEL:
        return json(await orchestrator.cancel(threadId, taskId))
      case THREAD_LIST:
        return json(
          orchestrator.list(threadId, {
            projectId: text(fields, 'projectId'),
            allProjects: fields.allProjects === true,
            cursor: integer(fields, 'cursor'),
            limit: integer(fields, 'limit'),
          }),
        )
      case THREAD_READ:
        return json(
          orchestrator.read(threadId, {
            threadId: target,
            view: fields.view === 'items' ? 'items' : 'messages',
            before: integer(fields, 'before'),
            limit: integer(fields, 'limit'),
            maxChars: integer(fields, 'maxChars'),
          }),
        )
      case THREAD_SEND: {
        const mode = text(fields, 'mode')
        if (mode !== undefined && !['auto', 'steer', 'queue', 'restart'].includes(mode))
          return errorResult(t.badMode(mode))
        return json(
          await orchestrator.send(
            threadId,
            { threadId: target, message: text(fields, 'message') ?? '', mode: mode as 'auto' | undefined },
            signal,
          ),
        )
      }
      case THREAD_WAIT:
        return json(
          await orchestrator.wait(threadId, { threadId: target, timeoutMs: integer(fields, 'timeoutMs') }, signal),
        )
      case THREAD_INTERRUPT:
        return json(await orchestrator.interrupt(threadId, target))
      case THREAD_LAUNCH:
        return json(
          await orchestrator.launch(threadId, {
            message: text(fields, 'message') ?? '',
            projectId: text(fields, 'projectId'),
            ...choices(fields),
          }),
        )
      case THREAD_RENAME:
        return json(
          orchestrator.rename(threadId, { threadId: text(fields, 'threadId'), title: text(fields, 'title') ?? '' }),
        )
      case THREAD_ANSWER:
        return json(
          orchestrator.answer(threadId, {
            threadId: target,
            approvalId: text(fields, 'approvalId'),
            answers: Array.isArray(fields.answers) ? fields.answers : [],
          }),
        )
      default:
        return errorResult(t.noTool(name))
    }
  } catch (error) {
    return errorResult((error as Error).message)
  }
}

export class ConsoleMcp {
  get titles(): ReadonlyMap<string, string> {
    return new Map(Object.entries(copyOf(toolTitlesCopy)))
  }

  readonly #orchestrator: Orchestrator
  readonly #version: string
  readonly #climbs: Climbs | null

  constructor(orchestrator: Orchestrator, version = '0.0.0', climbs: Climbs | null = null) {
    this.#orchestrator = orchestrator
    this.#version = version
    this.#climbs = climbs
  }

  #tools(threadId: string, language: Language) {
    const tools = toolsFor(this.#orchestrator.canDelegate(threadId), language)
    return this.#climbs ? climbToolsFor(this.#climbs, threadId, tools, language) : tools
  }

  toolNames(threadId: string) {
    return new Set(this.#tools(threadId, 'zh').map((tool) => tool.name))
  }

  async handle(req: IncomingMessage, res: ServerResponse, threadId: string, language: Language = 'zh') {
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' }).end()
      return
    }
    const closed = new AbortController()
    res.on('close', () => closed.abort())
    const server = new Server(
      { name: 'dfs-console', title: orchestratorToolsText[language].serverTitle, version: this.#version },
      { capabilities: { tools: {} } },
    )
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: this.#tools(threadId, language) }))
    server.setRequestHandler(CallToolRequestSchema, async (call, extra) =>
      callTool(
        this.#orchestrator,
        threadId,
        call.params.name,
        call.params.arguments,
        AbortSignal.any([closed.signal, extra.signal]),
        this.#climbs,
        language,
      ),
    )
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    await server.connect(transport)
    try {
      await transport.handleRequest(req, res)
    } finally {
      await transport.close().catch(() => {})
      await server.close().catch(() => {})
    }
  }
}
