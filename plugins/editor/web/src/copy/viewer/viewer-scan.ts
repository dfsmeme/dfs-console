import { bilingual } from '@dfs/contracts'

export const viewerScanCopy = bilingual({
  zh: {
    badProps: (id: string | number | null | undefined, failure: string | number | null | undefined) =>
      `合成 ${id} 的参数解析失败：${failure}`,
    rootError: (message: string | number | null | undefined) => `项目的根组件出错：${message}`,
  },
  en: {
    badProps: (id: string | number | null | undefined, failure: string | number | null | undefined) =>
      `Couldn't parse the props of composition ${id}: ${failure}`,
    rootError: (message: string | number | null | undefined) => `The project's root component failed: ${message}`,
  },
})
