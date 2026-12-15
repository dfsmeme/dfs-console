import { copyOf as agentCopy, COMPOSE_TEXT_LIMIT, COMPOSE_TITLE_LIMIT, copyOf, listSeparator } from '@dfs/contracts'
import type { ComposedText } from '@dfs/ui/lib/compose'
import type { PanelView } from '../../../shared/api'
import { designAgentText } from '../agent-text/board/design'
import { handOffCopy } from '../copy/board/hand-off'
import { materialName, panelCode, voiceOf } from './format'

const say = () => agentCopy(designAgentText)

function designPanelText(panel: PanelView, at: number) {
  const voice = voiceOf(panel).replace(/\n/g, ' ')
  const materials = panel.materials.map((material) =>
    material.ref ? materialName(material) : say().k13(material.what),
  )
  return [
    say().k17(at + 1, panel.id, panel.name ? say().k9(panel.name) : ''),
    voice ? say().k8(voice) : say().k7,
    panel.visual ? say().k6(panel.visual) : '',
    materials.length ? say().k16(materials.join(say().k5)) : '',
    panel.notes ? say().k4(panel.notes) : '',
  ]
    .filter(Boolean)
    .join('\n')
}

export function designText(picked: readonly PanelView[], panels: readonly PanelView[]): ComposedText {
  const texts = picked.map((panel) => designPanelText(panel, panels.indexOf(panel)))
  const text = [say().k15, ...texts, say().k14].join('\n\n')
  if (text.length > COMPOSE_TEXT_LIMIT) return { ok: false, error: copyOf(handOffCopy).designTooLong }
  const numbers = picked.map((panel) => panelCode(panels.indexOf(panel))).join(listSeparator())
  const names = numbers.length > 60 ? `${numbers.slice(0, 60)}…` : numbers
  return { ok: true, title: copyOf(handOffCopy).designTitle(names, picked.length).slice(0, COMPOSE_TITLE_LIMIT), text }
}
