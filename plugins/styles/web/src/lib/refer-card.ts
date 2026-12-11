import { copyOf, refHandoffId, type StyleBrief } from '@dfs/contracts'
import type { EffectBrief } from '../../../shared/effects'
import { lookSummary } from '../../../shared/sentence'
import { referAgentText } from '../agent-text/lib/refer'
import { referCopy } from '../copy/lib/refer'
import { handOffCopy } from '../copy/library/hand-off'

export interface ReferCard {
  title: string
  text: string
  handoff: string
}

export function styleCard(style: Pick<StyleBrief, 'id' | 'name' | 'look'>): ReferCard {
  const say = copyOf(referAgentText)
  const look = lookSummary(style.look)
  return {
    title: copyOf(handOffCopy).style(style.name),
    text: [
      say.styleIntro(style.name),
      say.styleId(style.id),
      ...(look ? [say.lookLine(look)] : []),
      say.styleTool,
    ].join('\n'),
    handoff: refHandoffId('style', style.id),
  }
}

export function effectCard(effect: Pick<EffectBrief, 'id' | 'name' | 'summary'>): ReferCard {
  const say = copyOf(referAgentText)
  const summary = effect.summary.trim()
  return {
    title: copyOf(referCopy).effectTitle(effect.name),
    text: [
      say.effectIntro(effect.name),
      say.effectId(effect.id),
      ...(summary ? [say.summaryLine(summary)] : []),
      say.effectTool,
    ].join('\n'),
    handoff: refHandoffId('effect', effect.id),
  }
}
