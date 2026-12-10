import { bilingual } from '@dfs/contracts'

export const renderHostCopy = bilingual({
  zh: {
    assetsBad: (status: string | number | null | undefined) => `素材库响应异常（状态 ${status}）`,
  },
  en: {
    assetsBad: (status: string | number | null | undefined) =>
      `The asset library responded unexpectedly (status ${status})`,
  },
})
