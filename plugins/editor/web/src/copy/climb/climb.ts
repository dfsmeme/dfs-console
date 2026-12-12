import { bilingual } from '@dfs/contracts'

export const climbCopy = bilingual({
  zh: {
    viewName: '爬坡对比',
    action: '爬坡',
    notReviewed: '未评',
    recommended: ' · 推荐',
    seconds: (value: string | number | null | undefined) => `${value} 秒`,
    whole: '整片',
    shotLabel: (label: string) => `第 ${label} 个镜头`,
    panelLabel: (label: string) => label,
  },
  en: {
    viewName: 'Climb comparison',
    action: 'Climb',
    notReviewed: 'Not reviewed',
    recommended: ' · Recommended',
    seconds: (value: string | number | null | undefined) => `${value}s`,
    whole: 'Whole video',
    shotLabel: (label: string) => `Shot ${label}`,
    panelLabel: (label: string) => label,
  },
})
