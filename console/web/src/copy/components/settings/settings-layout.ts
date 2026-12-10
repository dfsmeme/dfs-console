import { bilingual } from '@dfs/contracts'

export const settingsLayoutCopy = bilingual({
  zh: {
    resetLabel: (label: string | number | null | undefined) => `${label}恢复默认值`,
    reset: '恢复默认值',
  },
  en: {
    resetLabel: (label: string | number | null | undefined) => `Reset ${label} to default`,
    reset: 'Reset to default',
  },
})
