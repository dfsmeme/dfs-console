import { copyOf } from '@dfs/contracts'
import type { EffectSiteInfo } from '../../../shared/api'
import { effectSiteAgentText } from '../agent-text/hyperframes/effect-site'
import { FrameVersions } from './frame-media'

export const NO_FRAME_VERSIONS = new FrameVersions()

export function effectComposeContext(effect: EffectSiteInfo) {
  const which = effect.draft
    ? copyOf(effectSiteAgentText).draft
    : effect.version
      ? copyOf(effectSiteAgentText).version(effect.version)
      : copyOf(effectSiteAgentText).current
  return [
    copyOf(effectSiteAgentText).context(effect.name, effect.id, which),
    copyOf(effectSiteAgentText).codeHint,
  ].join('\n')
}
