import {
  copyOf as agentCopy,
  COMPOSE_TEXT_LIMIT,
  COMPOSE_TITLE_LIMIT,
  copyOf,
  DESIGN_STATUS_LABELS,
  listSeparator,
} from '@dfs/contracts'
import type { PanelView } from '../../../shared/api'
import { designAgentText } from '../agent-text/board/design'
import { handOffCopy } from '../copy/board/hand-off'
import type { ComposedText } from './comments'
import { materialName, shotVoice, voiceOf } from './format'

const say = () => agentCopy(designAgentText)

const designIntro = () => say().k15

const designOutro = () => say().k14

function designPanelText(panel: PanelView, at: number, only: ReadonlySet<string> | null) {
  const voice = voiceOf(panel).replace(/\n/g, ' ')
  const materials = panel.materials.map((material) =>
    material.ref ? materialName(material) : say().k13(material.what),
  )
  const { status, details } = panel.design
  const shots = panel.shots.map((shot) => {
    const lines = shotVoice(panel, shot).replace(/\n/g, ' ')
    const pick = only?.has(shot.id) ? say().k12 : ''
    return say().k18(
      shot.number,
      shot.id,
      copyOf(DESIGN_STATUS_LABELS)[shot.design.status],
      pick,
      lines || say().k11,
      shot.transition ? say().k10(shot.transition) : '',
    )
  })
  return [
    say().k17(at + 1, panel.id, panel.name ? say().k9(panel.name) : '', copyOf(DESIGN_STATUS_LABELS)[status]),
    voice ? say().k8(voice) : say().k7(panel.seconds ?? '?'),
    panel.visual ? say().k6(panel.visual) : '',
    materials.length ? say().k16(materials.join(say().k5)) : '',
    panel.notes ? say().k4(panel.notes) : '',
    shots.length ? say().k3(shots.join('\n')) : say().k2,
    only ? say().k1 : '',
    status === 'stale' ? say().k0(details.map((line) => `- ${line}`).join('\n')) : '',
  ]
    .filter(Boolean)
    .join('\n')
}

export function designText(
  picked: readonly PanelView[],
  panels: readonly PanelView[],
  only: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
): ComposedText {
  const texts = picked.map((panel) => designPanelText(panel, panels.indexOf(panel), only.get(panel.id) ?? null))
  const text = [designIntro(), ...texts, designOutro()].join('\n\n')
  if (text.length > COMPOSE_TEXT_LIMIT) return { ok: false, error: copyOf(handOffCopy).designTooLong }
  const numbers = picked.map((panel) => panels.indexOf(panel) + 1).join(listSeparator())
  const names = numbers.length > 60 ? `${numbers.slice(0, 60)}…` : numbers
  return { ok: true, title: copyOf(handOffCopy).designTitle(names, picked.length).slice(0, COMPOSE_TITLE_LIMIT), text }
}
