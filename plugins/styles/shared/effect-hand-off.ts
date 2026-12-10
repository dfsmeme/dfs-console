import { copyOf, EFFECT_CURATION_AUDIENCE } from '@dfs/contracts'
import { effectHandOffAgentText } from './agent-text/effect-hand-off.ts'
import { formatBytes } from './bytes.ts'
import { effectHandOffCopy } from './copy/effect-hand-off.ts'
import { type EffectDraftDetail, originLine } from './effects.ts'

export const EFFECT_SKILL = (): string => copyOf(effectHandOffAgentText).skill
export const EFFECT_STOPPED_NOTE = (): string => copyOf(effectHandOffCopy).interrupted
export const EFFECT_RESUME_LINE = (): string => copyOf(effectHandOffAgentText).resume

export function effectHandoff(draft: EffectDraftDetail, resume = false) {
  const { state } = draft
  const bytes = state.originals.reduce((sum, file) => sum + file.size, 0)
  const lines =
    draft.kind === 'new'
      ? [
          copyOf(effectHandOffAgentText).newTitle(draft.name),
          copyOf(effectHandOffAgentText).idLine(draft.id),
          copyOf(effectHandOffAgentText).originLine(originLine(state.origin)),
          copyOf(effectHandOffAgentText).originalsLine(state.originals.length, formatBytes(bytes)),
          ...(state.links.length ? [copyOf(effectHandOffAgentText).linksLine(state.links)] : []),
          ...(resume ? [EFFECT_RESUME_LINE()] : []),
          copyOf(effectHandOffAgentText).newAsk(EFFECT_SKILL()),
        ]
      : [
          copyOf(effectHandOffAgentText).reviseTitle(draft.name, draft.base),
          copyOf(effectHandOffAgentText).idLine(draft.id),
          ...(resume ? [EFFECT_RESUME_LINE()] : []),
          copyOf(effectHandOffAgentText).reviseAsk(EFFECT_SKILL()),
        ]
  return {
    title: `${draft.kind === 'new' ? copyOf(effectHandOffCopy).curate : copyOf(effectHandOffCopy).revise} · ${draft.name}`,
    text: lines.join('\n'),
    stoppedNote: EFFECT_STOPPED_NOTE(),
    audience: EFFECT_CURATION_AUDIENCE,
  }
}
