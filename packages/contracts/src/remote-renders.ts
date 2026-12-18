import { z } from 'zod'

export const HOST_REMOTE_RENDERS_PATH = '/host/remote-renders'
export const PLUGIN_REMOTE_RENDERS_ENV = 'DFS_PLUGIN_REMOTE_RENDERS'
export const REMOTE_RENDERS_BODY_LIMIT = 64 * 1024

export const REMOTE_RENDER_ACTIONS = ['state', 'start', 'cancel', 'log', 'compositions', 'thumbnail'] as const

export type RemoteRenderAction = (typeof REMOTE_RENDER_ACTIONS)[number]

export const RemoteRendersRequest = z.object({
  action: z.enum(REMOTE_RENDER_ACTIONS),
  request: z.unknown().optional(),
  id: z.string().min(1).max(80).optional(),
  engine: z.string().min(1).max(40).optional(),
  dir: z.string().max(500).optional(),
})

export type RemoteRendersRequest = z.infer<typeof RemoteRendersRequest>

export type RemoteRendersReply = { ok: true; value: unknown } | { ok: false; code: string; error: string }
