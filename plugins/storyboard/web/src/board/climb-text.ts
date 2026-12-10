import { copyOf as agentCopy, copyOf, listSeparator } from '@dfs/contracts'
import type { PanelView } from '../../../shared/api'
import { climbAgentText } from '../agent-text/board/climb-text'
import { handOffCopy } from '../copy/board/hand-off'

const say = () => agentCopy(climbAgentText)

export function climbScope(panels: readonly Pick<PanelView, 'id' | 'shots'>[], ids: readonly string[]) {
  const wanted = new Set(ids)
  return panels
    .filter((panel) => wanted.has(panel.id) || panel.shots.some((shot) => wanted.has(shot.id)))
    .map((panel) => panel.id)
}

export function climbText(panels: readonly Pick<PanelView, 'id'>[], scope: readonly string[]) {
  const skill = say().k3
  if (!scope.length || scope.length === panels.length)
    return { ok: true as const, title: copyOf(handOffCopy).climbWhole, text: say().k2(skill) }
  const numbers = scope.map((id) => panels.findIndex((panel) => panel.id === id) + 1).join(say().k1)
  return {
    ok: true as const,
    title: copyOf(handOffCopy).climbTitle(
      scope.map((id) => panels.findIndex((panel) => panel.id === id) + 1).join(listSeparator()),
    ),
    text: say().k4(numbers, scope.join(say().k0), skill),
  }
}
