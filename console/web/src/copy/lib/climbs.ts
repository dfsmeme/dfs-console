import { bilingual } from '@dfs/contracts'

export const climbsCopy = bilingual({
  zh: {
    climbWindow: '爬坡',
    stopped: (stopped: string | number | null | undefined, stopReason: string | number | null | undefined) =>
      `${stopped}：${stopReason}`,
  },
  en: {
    climbWindow: 'Hill climb',
    stopped: (stopped: string | number | null | undefined, stopReason: string | number | null | undefined) =>
      `${stopped}: ${stopReason}`,
  },
})
