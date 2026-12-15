import { copyOf } from '@dfs/contracts'
import type { Moment } from '@/timeline/panels'

import { momentCopy } from '../copy/editor/moment'
import { frameClock } from './preview-menu-model'

export function momentTitle(moment: Moment, fps: number) {
  return [copyOf(momentCopy).now, moment.short, frameClock(moment.frame, fps)].filter(Boolean).join(' · ')
}
