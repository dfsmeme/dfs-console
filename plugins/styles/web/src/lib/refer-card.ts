import {
  type CardPreview,
  type CitationSource,
  COMPOSE_TITLE_LIMIT,
  type ComposeRef,
  copyOf,
  lookSummary,
  pluginBase,
  refHandoffId,
  STYLES_API,
  STYLES_PLUGIN_ID,
  type StyleBrief,
} from '@dfs/contracts'
import type { EffectBrief } from '../../../shared/effects'
import { referAgentText } from '../agent-text/lib/refer'
import { referCopy } from '../copy/lib/refer'
import { handOffCopy } from '../copy/library/hand-off'

export interface ReferCard {
  title: string
  text: string
  handoff: string
  source: CitationSource
  refs: ComposeRef[]
  preview: CardPreview
}

const BASE = pluginBase(null, STYLES_PLUGIN_ID)

function stylePreview(style: Pick<StyleBrief, 'id' | 'version' | 'shownCover'>): CardPreview {
  return {
    icon: 'palette',
    ...(style.shownCover ? { thumb: `${BASE}${STYLES_API.shownCover(style.id)}?v=${style.version}` } : {}),
  }
}

function effectPreview(effect: Pick<EffectBrief, 'id' | 'version' | 'cover'>): CardPreview {
  return {
    icon: 'sparkles',
    ...(effect.cover ? { thumb: `${BASE}api/effects/${encodeURIComponent(effect.id)}/cover?s=${effect.version}` } : {}),
  }
}

export function styleCard(style: Pick<StyleBrief, 'id' | 'name' | 'look' | 'version' | 'shownCover'>): ReferCard {
  const say = copyOf(referAgentText)
  const look = lookSummary(style.look)
  return {
    title: copyOf(handOffCopy).style(style.name).slice(0, COMPOSE_TITLE_LIMIT),
    text: [
      say.styleIntro(style.name),
      say.styleId(style.id),
      ...(look ? [say.lookLine(look)] : []),
      say.styleTool,
    ].join('\n'),
    handoff: refHandoffId('style', style.id),
    source: { window: STYLES_PLUGIN_ID, params: { style: style.id } },
    refs: [{ kind: 'style', id: style.id }],
    preview: stylePreview(style),
  }
}

export function effectCard(effect: Pick<EffectBrief, 'id' | 'name' | 'summary' | 'version' | 'cover'>): ReferCard {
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
    source: { window: STYLES_PLUGIN_ID, params: { effect: effect.id } },
    refs: [{ kind: 'effect', id: effect.id }],
    preview: effectPreview(effect),
  }
}
