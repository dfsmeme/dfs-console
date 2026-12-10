import { bilingual } from '@dfs/contracts'

export const clipboardCopy = bilingual({
  zh: {
    copied: '已复制路径',
    failed: '复制失败：浏览器不允许写入剪贴板',
  },
  en: {
    copied: 'Path copied',
    failed: "Couldn't copy: the browser doesn't allow writing to the clipboard",
  },
})
