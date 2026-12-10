import { bilingual } from '@dfs/contracts'

export const gitCopy = bilingual({
  zh: {
    failed: (
      value: string | number | null | undefined,
      value2: string | number | null | undefined,
      value3: string | number | null | undefined,
    ) => `git ${value} 失败（${value2}）：${value3}`,
    terminated: '已终止',
  },
  en: {
    failed: (
      value: string | number | null | undefined,
      value2: string | number | null | undefined,
      value3: string | number | null | undefined,
    ) => `git ${value} failed (${value2}): ${value3}`,
    terminated: 'terminated',
  },
})
