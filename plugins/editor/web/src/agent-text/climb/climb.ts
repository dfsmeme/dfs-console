import { bilingual } from '@dfs/contracts'

type ClimbScope = { id: string; label: string; layer: 'panel' | 'shot' } | null

export const climbAgentText = bilingual({
  zh: {
    handoff: (scope: ClimbScope) =>
      scope
        ? `爬坡：样片的${scope.layer === 'shot' ? `第 ${scope.label} 个镜头` : scope.label}（范围 ID ${scope.id}）。先读 skill『样片爬坡』（video-climb）建设置卡片。`
        : '爬坡：样片整片。先读 skill『样片爬坡』（video-climb）建设置卡片。',
  },
  en: {
    handoff: (scope: ClimbScope) =>
      scope
        ? `Hill climb: the sample's ${scope.layer === 'shot' ? `shot ${scope.label}` : scope.label} (scope ID ${scope.id}). First read the skill "Sample hill climb" (video-climb) to create the setup card.`
        : 'Hill climb: the whole sample. First read the skill "Sample hill climb" (video-climb) to create the setup card.',
  },
})
