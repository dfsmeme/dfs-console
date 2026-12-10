import { bilingual } from '@dfs/contracts'

export const listCountCopy = bilingual({
  zh: {
    total: (total: string | number | null | undefined) => `共 ${total} 个`,
    filtered: (total: string | number | null | undefined, scopeTotal: string | number | null | undefined) =>
      `筛出 ${total} 个，共 ${scopeTotal} 个`,
  },
  en: {
    total: (total: string | number | null | undefined) => `${total} in total`,
    filtered: (total: string | number | null | undefined, scopeTotal: string | number | null | undefined) =>
      `${total} of ${scopeTotal}`,
  },
})
