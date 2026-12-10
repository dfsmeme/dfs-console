import { bilingual } from '@dfs/contracts'

export const exporterCopy = bilingual({
  zh: {
    noStyle: (id: string | number | null | undefined) => `风格库中没有 ${id}`,
    fileMissing: (path: string | number | null | undefined) => `文件丢失：${path}`,
  },
  en: {
    noStyle: (id: string | number | null | undefined) => `${id} isn't in the style library`,
    fileMissing: (path: string | number | null | undefined) => `File missing: ${path}`,
  },
})
