import { z } from 'zod'
import { CreatedTargets, PluginCard } from './console-links.ts'
import { LANGUAGE_CHANGED_EVENT, Language } from './i18n.ts'
import { ProjectId } from './ids.ts'
import { ItemKindId, PluginId, pluginBase, splitPluginPath } from './plugin.ts'
import { ToolAudience } from './tool-audience.ts'

export const HOST_API_PREFIX = '/host/'
export const HOST_PROJECTS_PATH = '/host/projects'
export const HOST_CREATED_PATH = '/host/created'
export const HOST_CARDS_PATH = '/host/cards'
export const HOST_THREADS_PATH = '/host/threads'
export const HOST_HAND_OFFS_PATH = '/host/hand-offs'
export const HOST_GENERATE_PATH = '/host/generate'
export const PLUGIN_CALLER_HEADER = 'x-dfs-caller-plugin'
export const PROJECT_REMOVED_EVENT = 'project-removed'
export const USED_ITEMS_CHANGED_EVENT = 'used-items-changed'
export const PROJECT_ITEMS_CHANGED_EVENT = 'project-items-changed'
export const TURN_STOPPED_EVENT = 'turn-stopped'

export function hostThreadPath(threadId: string) {
  return `${HOST_THREADS_PATH}/${encodeURIComponent(threadId)}`
}

export function hostGeneratedImagePath(threadId: string, hash: string) {
  return `${hostThreadPath(threadId)}/generated-images/${hash}`
}

export function hostPluginPath(projectId: string | null, pluginId: string, path = '') {
  return `${HOST_API_PREFIX.slice(0, -1)}${pluginBase(projectId, pluginId)}${path}`
}

export interface HostPluginCall {
  projectId: string | null
  pluginId: string
  path: string
}

export function parseHostPluginPath(pathname: string): HostPluginCall | null {
  if (!pathname.startsWith(HOST_API_PREFIX)) return null
  const parsed = splitPluginPath(pathname.slice(HOST_API_PREFIX.length - 1))
  if (!parsed) return null
  return { projectId: parsed.projectId, pluginId: parsed.pluginId, path: parsed.suffix.slice(1) }
}

export const HostEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal(PROJECT_REMOVED_EVENT), projectId: ProjectId }),
  z.object({ type: z.literal(LANGUAGE_CHANGED_EVENT), language: Language }),
  z.object({ type: z.literal(USED_ITEMS_CHANGED_EVENT), kinds: z.array(ItemKindId) }),
  z.object({ type: z.literal(PROJECT_ITEMS_CHANGED_EVENT), projectId: ProjectId, plugin: PluginId }),
  z.object({ type: z.literal(TURN_STOPPED_EVENT), threadId: z.string().min(1).max(100) }),
])

export type HostEvent = z.infer<typeof HostEvent>

export const HostProject = z.object({
  id: ProjectId,
  name: z.string(),
  title: z.string().nullable().default(null),
  dir: z.string().nullable().default(null),
})

export type HostProject = z.infer<typeof HostProject>

export const HostProjects = z.object({ projects: z.array(HostProject) })

export type HostProjects = z.infer<typeof HostProjects>

export const HostCreated = z.object({ targets: CreatedTargets })

export type HostCreated = z.infer<typeof HostCreated>

export const HostCard = z.object({ threadId: z.string().min(1).max(100), card: PluginCard })

export type HostCard = z.infer<typeof HostCard>

export const HostCardAdded = z.object({ itemId: z.string() })

export type HostCardAdded = z.infer<typeof HostCardAdded>

export const HOST_HAND_OFF_TEXT_LIMIT = 20000

export const HostHandOff = z.object({
  threadId: z.string().min(1).max(100),
  title: z.string().trim().min(1).max(200),
  text: z.string().trim().min(1).max(HOST_HAND_OFF_TEXT_LIMIT),
  stoppedNote: z.string().trim().min(1).max(500).optional(),
  audience: ToolAudience.optional(),
})

export type HostHandOff = z.infer<typeof HostHandOff>

export const HostHandedOff = z.object({ threadId: z.string().min(1), title: z.string(), link: z.string().min(1) })

export type HostHandedOff = z.infer<typeof HostHandedOff>

export const HOST_THREAD_STATES = ['idle', 'running', 'waiting'] as const

export const HostThread = z.object({
  id: z.string(),
  projectId: z.string(),
  title: z.string(),
  parentId: z.string().nullable(),
  state: z.enum(HOST_THREAD_STATES),
  worktree: z.string().nullable().default(null),
})

export type HostThread = z.infer<typeof HostThread>

export const HostGeneratedImage = z.object({ generated: z.boolean() })

export type HostGeneratedImage = z.infer<typeof HostGeneratedImage>

export const HOST_TRANSFERS_PATH = '/host/transfers'

export const HostTransfer = z.object({
  threadId: z.string().min(1).max(100),
  id: z.string().min(1).max(100).optional(),
  name: z.string().min(1).max(500),
  total: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
  state: z.enum(['running', 'done', 'failed', 'stopped']),
  error: z.string().max(2000).nullable().default(null),
})

export type HostTransfer = z.infer<typeof HostTransfer>

export const HostTransferReply = z.object({ id: z.string(), stop: z.boolean() })

export type HostTransferReply = z.infer<typeof HostTransferReply>

export const HOST_GENERATE_PROMPT_LIMIT = 60_000
export const HOST_GENERATE_TIMEOUT_MS = 240_000

export const HostGenerate = z.object({
  prompt: z.string().trim().min(1).max(HOST_GENERATE_PROMPT_LIMIT),
  schema: z.record(z.string(), z.unknown()),
  attended: z.boolean().default(false),
})

export type HostGenerate = z.infer<typeof HostGenerate>

export const HostGenerated = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), value: z.unknown(), model: z.string() }),
  z.object({
    ok: z.literal(false),
    reason: z.enum(['unavailable', 'unattended', 'busy', 'failed']),
    error: z.string(),
  }),
])

export type HostGenerated = z.infer<typeof HostGenerated>

export const PluginDailyReply = z.object({ nextAt: z.number().int().nonnegative() })

export type PluginDailyReply = z.infer<typeof PluginDailyReply>
