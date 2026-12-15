import { bilingual } from '@dfs/contracts'

export const problemsCopy = bilingual({
  zh: {
    loadFailed: (url: string | number | null | undefined) => `${url} 载入失败：文件不存在或无法读取`,
    versions: (value: string | number | null | undefined, editor: string | number | null | undefined) =>
      `项目 ${value} · 剪辑 ${editor}`,
  },
  en: {
    loadFailed: (url: string | number | null | undefined) =>
      `${url} failed to load: the file doesn't exist or can't be read`,
    versions: (value: string | number | null | undefined, editor: string | number | null | undefined) =>
      `Project ${value} · Editor ${editor}`,
  },
})
