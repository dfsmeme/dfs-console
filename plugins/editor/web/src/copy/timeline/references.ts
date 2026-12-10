import { bilingual } from '@dfs/contracts'

export const referencesCopy = bilingual({
  zh: {
    occurrence: (total: string | number | null | undefined, index: string | number | null | undefined) =>
      `此段代码在片中使用 ${total} 次（当前为第 ${index} 次）`,
  },
  en: {
    occurrence: (total: string | number | null | undefined, index: string | number | null | undefined) =>
      `This code is used ${total} times in the video (this is #${index})`,
  },
})
