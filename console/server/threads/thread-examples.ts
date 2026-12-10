import { collectStages, type Engine, type LocalizedText, type StageDeclaration, stagesForEngine } from '@dfs/contracts'
import type { ThreadExample } from '../../shared/api.ts'

export function threadExamples(
  manifests: readonly { id: string; name: LocalizedText; icon?: string; stages: readonly StageDeclaration[] }[],
  engine: Engine | null,
): ThreadExample[] {
  const icons = new Map<string, string | null>(manifests.map((manifest) => [manifest.id, manifest.icon ?? null]))
  return stagesForEngine(collectStages(manifests), engine).flatMap((stage) =>
    stage.example
      ? [
          {
            stage: stage.id,
            plugin: stage.plugin,
            icon: icons.get(stage.plugin) ?? null,
            name: stage.name,
            text: stage.example,
          },
        ]
      : [],
  )
}
