import { z } from 'zod'
import { CONTRACTS_COPY } from './copy.ts'
import { copyOf } from './i18n.ts'

export const RENDER_NAME_PATTERN = '[A-Za-z0-9][A-Za-z0-9_.-]{0,79}'
export const RENDER_NOTE_LIMIT = 200

export const RenderName = z
  .string()
  .regex(new RegExp(`^${RENDER_NAME_PATTERN}$`))
  .refine((name) => !name.toLowerCase().endsWith('.mp4'), { error: () => copyOf(CONTRACTS_COPY).renderNameMp4 })

export const RenderBy = z.enum(['owner', 'agent'])

export type RenderBy = z.infer<typeof RenderBy>

export const RenderResult = z.enum(['done', 'failed', 'canceled'])

export type RenderResult = z.infer<typeof RenderResult>

export const RenderRevision = z.object({
  commit: z.string().nullable(),
  dirty: z.boolean(),
  fingerprint: z.string().nullable(),
})

export type RenderRevision = z.infer<typeof RenderRevision>

export function renderFileVersion(file: { dev: bigint; ino: bigint; size: bigint; mtimeNs: bigint }) {
  return `${file.dev}:${file.ino}:${file.size}:${file.mtimeNs}`
}
