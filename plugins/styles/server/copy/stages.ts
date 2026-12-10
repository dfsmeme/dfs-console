import { bilingual } from '@dfs/contracts'

export const stagesCopy = bilingual({
  zh: {
    status: (status: string | number | null | undefined) => `返回 ${status}`,
    stagesFailed: (message: string | number | null | undefined) => `取不到各插件的环节：${message}`,
  },
  en: {
    status: (status: string | number | null | undefined) => `Status ${status}`,
    stagesFailed: (message: string | number | null | undefined) => `Couldn't get the plugins' stages: ${message}`,
  },
})
