import { bilingual } from '@dfs/contracts'

export const pickedBarCopy = bilingual({
  zh: {
    panels: (panels: string | number | null | undefined) => `${panels} 条`,
    shots: (shots: string | number | null | undefined) => `${shots} 个镜头`,
    picked: '已选',
    browse: '连续查看',
    addNote: '添加意见',
    listen: '试听口播',
    design: '设计镜头',
    climb: '爬坡',
    clear: '取消选择',
  },
  en: {
    panels: (panels: string | number | null | undefined) => `${panels} panels`,
    shots: (shots: string | number | null | undefined) => `${shots} shots`,
    picked: 'Selected',
    browse: 'View in sequence',
    addNote: 'Add note',
    listen: 'Play voiceover',
    design: 'Design shots',
    climb: 'Climb',
    clear: 'Clear selection',
  },
})
