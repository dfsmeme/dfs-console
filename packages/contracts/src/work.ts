import { z } from 'zod'

export const PLUGIN_WORK_KINDS = ['upload', 'render', 'trial', 'transcribe', 'engine', 'model', 'write'] as const

export const PluginWorkKind = z.enum(PLUGIN_WORK_KINDS)

export type PluginWorkKind = z.infer<typeof PluginWorkKind>

export const PluginWork = z.object({
  kinds: z.array(PluginWorkKind).max(PLUGIN_WORK_KINDS.length),
})

export type PluginWork = z.infer<typeof PluginWork>

export function parsePluginWork(raw: unknown): PluginWork | null {
  const parsed = PluginWork.safeParse(raw)
  return parsed.success ? parsed.data : null
}
