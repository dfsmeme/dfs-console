import { bilingual } from '@dfs/contracts'

export const contextMenuCopy = bilingual({
  zh: {
    copied: (what: string | number | null | undefined) => `已复制${what}`,
    copyFailed: '复制失败：浏览器禁止写入剪贴板',
  },
  en: {
    copied: (what: string | number | null | undefined) => `Copied ${what}`,
    copyFailed: "Couldn't copy: the browser blocked clipboard access",
  },
})
