import { bilingual } from '@dfs/contracts'

export const formatCopy = bilingual({
  zh: {
    panel: (value: string | number | null | undefined) => `第 ${value} 条`,
    owner: '负责人',
    agent: '助手',
    seconds: (seconds: string | number | null | undefined) => `${seconds} 秒`,
    shotOf: (value: string | number | null | undefined, value2: string | number | null | undefined) =>
      `第 ${value} 条的第 ${value2} 个镜头`,
  },
  en: {
    panel: (value: string | number | null | undefined) => `Panel ${value}`,
    owner: 'Owner',
    agent: 'Agent',
    seconds: (seconds: string | number | null | undefined) => `${seconds}s`,
    shotOf: (value: string | number | null | undefined, value2: string | number | null | undefined) =>
      `Shot ${value2} of panel ${value}`,
  },
})
