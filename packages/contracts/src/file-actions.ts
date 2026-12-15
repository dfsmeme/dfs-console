import { z } from 'zod'
import { FileActionId } from './plugin.ts'

export const FILE_ACTION_PATHS_LIMIT = 500
export const FILE_ACTION_JOB_LINES_LIMIT = 10

const Paths = z.array(z.string().min(1).max(4096)).min(1).max(FILE_ACTION_PATHS_LIMIT)
const JobId = z.string().min(1).max(100)

export const FileActionCall = z.discriminatedUnion('action', [
  z.object({ action: z.literal('state'), id: FileActionId, paths: Paths }),
  z.object({ action: z.literal('run'), id: FileActionId, paths: Paths }),
  z.object({ action: z.literal('progress'), id: FileActionId, job: JobId }),
  z.object({ action: z.literal('stop'), id: FileActionId, job: JobId }),
])

export type FileActionCall = z.infer<typeof FileActionCall>

export const FileActionRequest = z.object({ projectId: z.string().min(1).max(64), call: FileActionCall })

export type FileActionRequest = z.infer<typeof FileActionRequest>

export const FileActionState = z.object({
  enabled: z.boolean(),
  label: z.string().nullable().default(null),
  reason: z.string().nullable().default(null),
  job: JobId.nullable().default(null),
})

export type FileActionState = z.infer<typeof FileActionState>

export const FileActionJob = z.object({
  id: JobId,
  ended: z.boolean(),
  tone: z.enum(['info', 'success', 'warning', 'error']),
  title: z.string(),
  lines: z.array(z.string()).max(FILE_ACTION_JOB_LINES_LIMIT).default([]),
})

export type FileActionJob = z.infer<typeof FileActionJob>

export const FileActionAnswer = z.object({
  state: FileActionState.nullable().default(null),
  job: FileActionJob.nullable().default(null),
  error: z.string().nullable().default(null),
})

export type FileActionAnswer = z.infer<typeof FileActionAnswer>
