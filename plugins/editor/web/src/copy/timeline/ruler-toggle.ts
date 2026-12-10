import { bilingual } from '@dfs/contracts'

export const rulerToggleCopy = bilingual({
  zh: {
    loose: (loose: string | number | null | undefined) => `${loose} 段，不在分镜中`,
    panels: (panels: string | number | null | undefined) => `${panels} 条`,
    shots: (shots: string | number | null | undefined) => `${shots} 个镜头`,
    unmatched: (loose: string | number | null | undefined) => `${loose} 段未匹配`,
    loop: '循环',
    playOnly: '仅播放',
    loopShot: '循环当前镜头',
    loopPanel: '循环当前分镜',
  },
  en: {
    loose: (loose: string | number | null | undefined) => `${loose} segments not in the storyboard`,
    panels: (panels: string | number | null | undefined) => `${panels} panels`,
    shots: (shots: string | number | null | undefined) => `${shots} shots`,
    unmatched: (loose: string | number | null | undefined) => `${loose} segments unmatched`,
    loop: 'Loop',
    playOnly: 'Play only',
    loopShot: 'Loop current shot',
    loopPanel: 'Loop current panel',
  },
})
