import { z } from 'zod'
import { CreatedTargets, PluginCard } from './console-links.ts'
import { LANGUAGE_CHANGED_EVENT, Language } from './i18n.ts'
import { ProjectId } from './ids.ts'
import { ItemKindId, pluginBase } from './plugin.ts'
import { ToolAudience } from './tool-audience.ts'

export const HOST_API_PREFIX = '/host/'
export const HOST_PROJECTS_PATH = '/host/projects'
export const HOST_CREATED_PATH = '/host/created'
export const HOST_CARDS_PATH = '/host/cards'
export const HOST_THREADS_PATH = '/host/threads'
export const HOST_HAND_OFFS_PATH = '/host/hand-offs'
export const PLUGIN_CALLER_HEADER = 'x-dfs-caller-plugin'
export const PROJECT_REMOVED_EVENT = 'project-removed'
export const USED_ITEMS_CHANGED_EVENT = 'used-items-changed'
export const TURN_STOPPED_EVENT = 'turn-stopped'

export function hostThreadPath(threadId: string) {
  return `${HOST_THREADS_PATH}/${encodeURIComponent(threadId)}`
}

export function hostPluginPath(projectId: string | null, pluginId: string, path = '') {
  return `${HOST_API_PREFIX.slice(0, -1)}${pluginBase(projectId, pluginId)}${path}`
}

const HOST_GLOBAL_PLUGIN = /^\/host\/plugins\/([^/]+)(\/.*)?$/
const HOST_PROJECT_PLUGIN = /^\/host\/projects\/([^/]+)\/plugins\/([^/]+)(\/.*)?$/

export interface HostPluginCall {
  projectId: string | null
  pluginId: string
  path: string
}

export function parseHostPluginPath(pathname: string): HostPluginCall | null {
  try {
    const global = HOST_GLOBAL_PLUGIN.exec(pathname)
    if (global?.[1])
      return { projectId: null, pluginId: decodeURIComponent(global[1]), path: (global[2] ?? '/').slice(1) }
    const project = HOST_PROJECT_PLUGIN.exec(pathname)
    if (!project?.[1] || !project[2]) return null
    return {
      projectId: decodeURIComponent(project[1]),
      pluginId: decodeURIComponent(project[2]),
      path: (project[3] ?? '/').slice(1),
    }
  } catch {
    return null
  }
}

export const HostEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal(PROJECT_REMOVED_EVENT), projectId: ProjectId }),
  z.object({ type: z.literal(LANGUAGE_CHANGED_EVENT), language: Language }),
  z.object({ type: z.literal(USED_ITEMS_CHANGED_EVENT), kinds: z.array(ItemKindId) }),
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
