import { bilingual } from '@dfs/contracts'

export const statusIndicatorCopy = bilingual({
  zh: {
    ok: '正常',
    busy: '正在处理',
    status: (summary: string | number | null | undefined, value: string | number | null | undefined) =>
      `状态：${summary}${value}`,
  },
  en: {
    ok: 'OK',
    busy: 'Working',
    status: (summary: string | number | null | undefined, value: string | number | null | undefined) =>
      `Status: ${summary}${value}`,
  },
})
