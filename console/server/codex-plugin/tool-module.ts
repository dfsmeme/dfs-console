import type { CallToolResult, ElicitRequestFormParams, ElicitResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { type ControlTarget, callControl } from '../control-socket.ts'
import { ACCESS_VERSION } from './allowed.ts'
import type { Workbench } from './mcp.ts'
import {
  type BindHow,
  CODEX_ACCESS_ACTION,
  CODEX_CALL_ACTION,
  CODEX_CHANGES_ACTION,
  CODEX_GUIDE_ACTION,
  CODEX_UNDO_ACTION,
  type CodexCaller,
  type CodexChange,
  type CodexListing,
  type CodexUndo,
  type ProjectAccess,
} from './tools.ts'

const CALL_TIMEOUT_MS = 12 * 60_000

export interface CodexBackend {
  projects: (caller: CodexCaller) => Promise<CodexListing>
  grant: (caller: CodexCaller, project: string, access: ProjectAccess) => Promise<CodexListing>
  revoke: (caller: CodexCaller, project: string) => Promise<CodexListing>
  bind: (caller: CodexCaller, project: string | null, how?: BindHow) => Promise<CodexListing>
  create: (caller: CodexCaller, project: { slug: string; title: string }) => Promise<CodexListing>
  tool: (
    caller: CodexCaller,
    project: string,
    name: string,
    args: Record<string, unknown>,
    options?: { requestId?: string | null; signal?: AbortSignal },
  ) => Promise<CallToolResult>
  changes: (caller: CodexCaller, project: string) => Promise<CodexChange[]>
  undo: (caller: CodexCaller, project: string, change: string | null, confirmed: boolean) => Promise<CodexUndo>
  guide: (caller: CodexCaller, topic: string | undefined, project: string | null) => Promise<string>
}

export interface ToolContext {
  caller: CodexCaller
  backend: CodexBackend
  ensure: () => Promise<Extract<Workbench, { state: 'ready' }>>
  workbench: () => Promise<Workbench>
  panel: (request: Record<string, unknown>) => Promise<unknown>
  ask: (params: Pick<ElicitRequestFormParams, 'message' | 'requestedSchema'>) => Promise<ElicitResult | null>
  signal: AbortSignal
}

export interface ToolModule {
  tools: () => Tool[]
  capabilities?: () => Record<string, object>
  call: (name: string, args: Record<string, unknown>, context: ToolContext) => Promise<CallToolResult | null>
}

const Meta = z.object({
  threadId: z.string().nullish().catch(null),
  callId: z.string().nullish().catch(null),
  'x-codex-turn-metadata': z
    .object({
      turn_id: z.string().nullish().catch(null),
      forked_from_thread_id: z.string().nullish().catch(null),
    })
    .nullish()
    .catch(null),
})

export function callerOf(meta: unknown, place: Pick<CodexCaller, 'cwd' | 'own'>): CodexCaller {
  const found = Meta.safeParse(meta ?? {}).data
  const turn = found?.['x-codex-turn-metadata']
  return {
    thread: found?.threadId ?? null,
    turn: turn?.turn_id ?? null,
    call: found?.callId ?? null,
    ...place,
    forkedFrom: turn?.forked_from_thread_id ?? null,
  }
}

export function appOnly(tool: Pick<Tool, '_meta'>) {
  const visibility = (tool._meta?.ui as { visibility?: unknown } | undefined)?.visibility
  return Array.isArray(visibility) && !visibility.includes('model')
}

export function controlBackend(target: ControlTarget): CodexBackend {
  const send = async <T>(action: string, body: unknown, signal?: AbortSignal) => {
    const reply = await callControl<T>(target, `/${action}`, {
      body,
      timeoutMs: CALL_TIMEOUT_MS,
      ...(signal ? { signal } : {}),
    })
    if (!reply.ok) throw new Error(reply.message)
    return reply.value
  }
  const access = (body: Record<string, unknown>) => send<CodexListing>(CODEX_ACCESS_ACTION, body)
  return {
    projects: (caller) => access({ action: 'list', caller }),
    grant: (caller, project, { scope, library }) => access({ action: 'grant', caller, project, scope, library }),
    revoke: (caller, project) => access({ action: 'revoke', caller, project }),
    bind: (caller, project, how) => access({ action: 'bind', caller, project, ...how }),
    create: (caller, { slug, title }) => access({ action: 'create', caller, slug, title }),
    tool: (caller, project, tool, args, { requestId = null, signal } = {}) =>
      send(CODEX_CALL_ACTION, { version: ACCESS_VERSION, caller, project, tool, args, requestId }, signal),
    changes: async (caller, project) =>
      (await send<{ changes: CodexChange[] }>(CODEX_CHANGES_ACTION, { caller, project })).changes,
    undo: (caller, project, change, confirmed) => send(CODEX_UNDO_ACTION, { caller, project, change, confirmed }),
    guide: async (caller, topic, project) =>
      (await send<{ text: string }>(CODEX_GUIDE_ACTION, { caller, topic, project })).text,
  }
}
