import { bilingual } from '@dfs/contracts'

export const portsCopy = bilingual({
  zh: {
    noPort: '无法获取空闲端口',
    healthTimeout: (value: string | number | null | undefined) => `${value} 秒内未通过健康检查`,
  },
  en: {
    noPort: "Can't get a free port",
    healthTimeout: (value: string | number | null | undefined) => `Health check didn't pass within ${value} seconds`,
  },
})
