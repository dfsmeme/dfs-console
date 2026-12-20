import { z } from 'zod'
import { CONTRACTS_COPY } from './copy.ts'
import { copyOf } from './i18n.ts'
import { ProjectId } from './ids.ts'

export const PROJECT_DELETE_ACTIONS = ['check', 'apply'] as const
export const PROJECT_DELETE_HEADER = 'x-dfs-project-delete'
export const PROJECT_DELETE_ONLY_ENV = 'DFS_PLUGIN_DELETE_ONLY'
export function projectDeleteOnly() {
  return copyOf(CONTRACTS_COPY).projectDeleteOnly
}

export const PROJECT_DELETE_TEXT_LIMIT = 300
export const PROJECT_DELETE_ITEM_LIMIT = 200
export const PROJECT_DELETE_ITEMS_LIMIT = 50
export const PROJECT_DELETE_LINES_LIMIT = 10
export const PROJECT_DELETE_PATH_LIMIT = 4096

export const ProjectDeleteRequest = z.object({
  projectId: ProjectId,
  action: z.enum(PROJECT_DELETE_ACTIONS),
  projectDir: z.string().min(1).max(PROJECT_DELETE_PATH_LIMIT).optional(),
  prepareOnly: z.boolean().optional(),
})

export type ProjectDeleteRequest = z.infer<typeof ProjectDeleteRequest>

const DeleteText = z.string().min(1).max(PROJECT_DELETE_TEXT_LIMIT)

export const ProjectDeleteLine = z.object({
  text: DeleteText,
  items: z.array(z.string().min(1).max(PROJECT_DELETE_ITEM_LIMIT)).max(PROJECT_DELETE_ITEMS_LIMIT).default([]),
})

export type ProjectDeleteLine = z.infer<typeof ProjectDeleteLine>

export const ProjectDeleteFailure = z.object({
  text: DeleteText,
  path: z.string().min(1).max(PROJECT_DELETE_PATH_LIMIT).nullable().default(null),
})

export type ProjectDeleteFailure = z.infer<typeof ProjectDeleteFailure>

export const ProjectDeleteReport = z.object({
  blocked: DeleteText.nullable().default(null),
  deletes: z.array(ProjectDeleteLine).max(PROJECT_DELETE_LINES_LIMIT).default([]),
  keeps: z.array(ProjectDeleteLine).max(PROJECT_DELETE_LINES_LIMIT).default([]),
  failures: z.array(ProjectDeleteFailure).max(PROJECT_DELETE_ITEMS_LIMIT).default([]),
})

export type ProjectDeleteReport = z.infer<typeof ProjectDeleteReport>

function clip(text: string, limit: number) {
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
}

export function clipProjectDeleteText(text: string) {
  return clip(text, PROJECT_DELETE_TEXT_LIMIT)
}

export function clipProjectDeleteItems(items: readonly string[]) {
  const clipped = items.map((item) => clip(item, PROJECT_DELETE_ITEM_LIMIT))
  if (clipped.length <= PROJECT_DELETE_ITEMS_LIMIT) return clipped
  return [
    ...clipped.slice(0, PROJECT_DELETE_ITEMS_LIMIT - 1),
    copyOf(CONTRACTS_COPY).moreItems(clipped.length - PROJECT_DELETE_ITEMS_LIMIT + 1),
  ]
}

export function projectDeleteErrorReason(error: unknown) {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown }
  const copy = copyOf(CONTRACTS_COPY)
  const known =
    typeof code === 'string' && Object.hasOwn(copy.deleteReasons, code) ? copy.deleteReasons[code] : undefined
  return clipProjectDeleteText(known ?? (typeof message === 'string' && message ? message : copy.unknownReason))
}
