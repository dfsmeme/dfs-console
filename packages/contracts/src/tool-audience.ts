import { z } from 'zod'

export const TOOL_AUDIENCE_META_KEY = 'dfs/audience'
export const CLIMB_AUDIENCE = 'climb'

export const ToolAudience = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,39}$/)
  .describe('Audience name: the kind of chat a plugin lists a tool in')

export type ToolAudience = z.infer<typeof ToolAudience>

export function audienceMeta(audience: ToolAudience) {
  return { [TOOL_AUDIENCE_META_KEY]: audience }
}

export function toolAudienceOf(tool: unknown): ToolAudience | null {
  if (!tool || typeof tool !== 'object') return null
  const meta = (tool as { _meta?: unknown })._meta
  if (!meta || typeof meta !== 'object') return null
  const value = (meta as Record<string, unknown>)[TOOL_AUDIENCE_META_KEY]
  if (value === undefined) return null
  const parsed = ToolAudience.safeParse(value)
  return parsed.success ? parsed.data : ''
}

export function toolListedFor(tool: unknown, audiences: ReadonlySet<string>) {
  const audience = toolAudienceOf(tool)
  return audience === null || audiences.has(audience)
}
