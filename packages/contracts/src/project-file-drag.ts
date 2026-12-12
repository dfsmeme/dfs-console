import { z } from 'zod'
import { isSafeRelPath } from './file-kinds.ts'

export const PROJECT_FILE_DRAG_TYPE = 'application/x-dfs-project-file+json'
export const PROJECT_FILE_DRAG_LIMIT = 20

export const ProjectFileDrag = z.object({
  v: z.literal(1),
  projectId: z.string().min(1).max(200),
  paths: z
    .array(
      z
        .string()
        .min(1)
        .max(1000)
        .refine((path) => isSafeRelPath(path)),
    )
    .min(1)
    .max(PROJECT_FILE_DRAG_LIMIT),
})

export type ProjectFileDrag = z.infer<typeof ProjectFileDrag>

export function projectFileDragData(projectId: string, paths: readonly string[]) {
  return JSON.stringify({ v: 1, projectId, paths: paths.slice(0, PROJECT_FILE_DRAG_LIMIT) } satisfies ProjectFileDrag)
}

export function parseProjectFileDrag(data: string): ProjectFileDrag | null {
  try {
    const parsed = ProjectFileDrag.safeParse(JSON.parse(data))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export function hasProjectFileDrag(types: ArrayLike<string>) {
  return Array.from(types).includes(PROJECT_FILE_DRAG_TYPE)
}

export function projectFileHandoffId(path: string) {
  return `file-${path}`.slice(0, 100)
}
