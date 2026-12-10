import { bothOf, type LocalizedText, localized } from '@dfs/contracts'
import { LockIcon, type LucideIcon, PenLineIcon, ShieldCheckIcon, ShieldOffIcon } from 'lucide-react'
import type { PermissionMode, ProviderId } from '../../../../shared/api'
import { runtimeModeConfigCopy } from '../../copy/components/chat/runtime-mode-config'

interface RuntimeModeOption {
  label: LocalizedText
  description: LocalizedText | Record<ProviderId, LocalizedText>
  icon: LucideIcon
}

export const runtimeModeConfig: Record<PermissionMode, RuntimeModeOption> = {
  supervised: {
    label: bothOf(runtimeModeConfigCopy, 'supervised'),
    description: {
      claude: bothOf(runtimeModeConfigCopy, 'supervisedClaude'),
      codex: bothOf(runtimeModeConfigCopy, 'supervisedCodex'),
      antigravity: bothOf(runtimeModeConfigCopy, 'supervisedAntigravity'),
      pi: bothOf(runtimeModeConfigCopy, 'supervisedPi'),
    },
    icon: LockIcon,
  },
  'auto-accept-edits': {
    label: bothOf(runtimeModeConfigCopy, 'autoEdits'),
    description: {
      claude: bothOf(runtimeModeConfigCopy, 'autoEditsClaude'),
      codex: bothOf(runtimeModeConfigCopy, 'autoEditsCodex'),
      antigravity: bothOf(runtimeModeConfigCopy, 'autoEditsAntigravity'),
      pi: bothOf(runtimeModeConfigCopy, 'autoEditsPi'),
    },
    icon: PenLineIcon,
  },
  auto: {
    label: bothOf(runtimeModeConfigCopy, 'auto'),
    description: bothOf(runtimeModeConfigCopy, 'autoDesc'),
    icon: ShieldCheckIcon,
  },
  'full-access': {
    label: bothOf(runtimeModeConfigCopy, 'full'),
    description: bothOf(runtimeModeConfigCopy, 'fullDesc'),
    icon: ShieldOffIcon,
  },
}

export function modeDescription(mode: PermissionMode, provider: ProviderId) {
  const { description } = runtimeModeConfig[mode]
  return typeof description === 'string' || 'zh' in description
    ? localized(description)
    : localized(description[provider])
}

export const runtimeModeOptions = Object.keys(runtimeModeConfig) as PermissionMode[]
