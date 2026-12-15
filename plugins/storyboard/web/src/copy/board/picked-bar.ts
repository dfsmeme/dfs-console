import { bilingual } from '@dfs/contracts'

export const pickedBarCopy = bilingual({
  zh: {
    panels: (panels: string | number | null | undefined) => `${panels} 个分镜`,
    addNote: '添加意见',
    listen: '试听口播',
    design: '设计镜头',
    climb: '爬坡',
  },
  en: {
    panels: (panels: string | number | null | undefined) => `${panels} panels`,
    addNote: 'Add note',
    listen: 'Play voiceover',
    design: 'Design shots',
    climb: 'Climb',
  },
})
