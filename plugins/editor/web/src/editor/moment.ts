import type { PickComposition } from '@dfs/contracts'
import { copyOf } from '@dfs/contracts'
import type { ComposeParams } from '@/lib/host'
import { type Moment, momentLines } from '@/timeline/panels'
import { momentAgentText } from '../agent-text/editor/moment'
import { momentCopy } from '../copy/editor/moment'
import { frameClock } from './preview-menu-model'

export function momentTitle(moment: Moment, fps: number) {
  return [copyOf(momentCopy).now, moment.short, frameClock(moment.frame, fps)].filter(Boolean).join(' · ')
}

export function momentHandoff(
  moment: Moment,
  composition: Pick<PickComposition, 'id' | 'fps'>,
  request: string,
  image: { data: string; mimeType: 'image/jpeg' } | null,
): ComposeParams {
  const title = momentTitle(moment, composition.fps)
  const text = [
    copyOf(momentAgentText).intro,
    copyOf(momentAgentText).composition(composition.id),
    ...momentLines(moment),
    image ? copyOf(momentAgentText).withImage : copyOf(momentAgentText).noImage,
  ].join('\n')
  return { title, text, draft: request.trim(), images: image ? [image] : [] }
}
