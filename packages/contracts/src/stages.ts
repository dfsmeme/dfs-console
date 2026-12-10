import { z } from 'zod'
import { CONTRACTS_COPY } from './copy.ts'
import { ENGINES } from './engines.ts'
import { copyOf, LocalizedText, localizedText } from './i18n.ts'

export const HOST_STAGES_PATH = '/host/stages'
export const PLUGIN_STAGES_LIMIT = 8
export const STAGE_NAME_LIMIT = 16
export const STAGE_SUMMARY_LIMIT = 60
export const STAGE_GUIDE_LIMIT = 80
export const STAGE_EXAMPLE_LIMIT = 30
export const RESERVED_STAGE_IDS = ['overview', 'look'] as const

export const AgentSkillName = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/)

export const StageId = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,31}$/, { error: () => copyOf(CONTRACTS_COPY).manifest.stageId })
  .refine((id) => !(RESERVED_STAGE_IDS as readonly string[]).includes(id), {
    error: () => copyOf(CONTRACTS_COPY).manifest.reservedStage,
  })

export const StageDeclaration = z.object({
  id: StageId,
  name: localizedText(STAGE_NAME_LIMIT),
  summary: localizedText(STAGE_SUMMARY_LIMIT),
  order: z.int(),
  skill: AgentSkillName.optional(),
  guide: localizedText(STAGE_GUIDE_LIMIT).optional(),
  example: localizedText(STAGE_EXAMPLE_LIMIT).optional(),
  engines: z.array(z.enum(ENGINES)).min(1).optional(),
})

export type StageDeclaration = z.infer<typeof StageDeclaration>

export const HostStage = StageDeclaration.extend({ plugin: z.string(), pluginName: LocalizedText })

export type HostStage = z.infer<typeof HostStage>

export const HostStages = z.object({ stages: z.array(HostStage) })

export type HostStages = z.infer<typeof HostStages>

export function collectStages(
  plugins: readonly { id: string; name: LocalizedText; stages: readonly StageDeclaration[] }[],
) {
  const seen = new Set<string>()
  const stages: HostStage[] = []
  for (const plugin of plugins) {
    for (const stage of plugin.stages) {
      if (seen.has(stage.id)) continue
      seen.add(stage.id)
      stages.push({ ...stage, plugin: plugin.id, pluginName: plugin.name })
    }
  }
  return stages
    .map((stage, at) => ({ stage, at }))
    .sort((a, b) => a.stage.order - b.stage.order || a.at - b.at)
    .map(({ stage }) => stage)
}
