import type { CallToolResult, ElicitRequestFormParams, ElicitResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { type ControlTarget, callControl } from '../control-socket.ts'
import { ACCESS_VERSION } from './allowed.ts'
import type { Workbench } from './mcp.ts'
import {
  CODEX_ACCESS_ACTION,
  CODEX_CALL_ACTION,
  CODEX_CHANGES_ACTION,
  CODEX_UNDO_ACTION,
  type CodexCaller,
  type CodexChange,
  type CodexProject,
  type CodexUndo,
  type ProjectAccess,
} from './tools.ts'

const CALL_TIMEOUT_MS = 12 * 60_000

export interface CodexBackend {
  projects: (caller: CodexCaller) => Promise<CodexProject[]>
  grant: (caller: CodexCaller, project: string, access: ProjectAccess) => Promise<CodexProject[]>
  revoke: (caller: CodexCaller, project: string) => Promise<CodexProject[]>
  tool: (
    caller: CodexCaller,
    project: string,
    name: string,
    args: Record<string, unknown>,
    options?: { requestId?: string | null; signal?: AbortSignal },
  ) => Promise<CallToolResult>
  changes: (caller: CodexCaller, project: string) => Promise<CodexChange[]>
  undo: (caller: CodexCaller, project: string, change: string | null, confirmed: boolean) => Promise<CodexUndo>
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
    .object({ turn_id: z.string().nullish().catch(null) })
    .nullish()
    .catch(null),
})

export function callerOf(meta: unknown): CodexCaller {
  const found = Meta.safeParse(meta ?? {}).data
  return {
    thread: found?.threadId ?? null,
    turn: found?.['x-codex-turn-metadata']?.turn_id ?? null,
    call: found?.callId ?? null,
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
  const access = async (body: Record<string, unknown>) =>
    (await send<{ projects: CodexProject[] }>(CODEX_ACCESS_ACTION, body)).projects
  return {
    projects: (caller) => access({ action: 'list', caller }),
    grant: (caller, project, { scope, library }) => access({ action: 'grant', caller, project, scope, library }),
    revoke: (caller, project) => access({ action: 'revoke', caller, project }),
    tool: (caller, project, tool, args, { requestId = null, signal } = {}) =>
      send(CODEX_CALL_ACTION, { version: ACCESS_VERSION, caller, project, tool, args, requestId }, signal),
    changes: async (caller, project) =>
      (await send<{ changes: CodexChange[] }>(CODEX_CHANGES_ACTION, { caller, project })).changes,
    undo: (caller, project, change, confirmed) => send(CODEX_UNDO_ACTION, { caller, project, change, confirmed }),
  }
}
