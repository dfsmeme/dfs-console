import { bilingual } from '@dfs/contracts'

export const hyperframesCheckCopy = bilingual({
  zh: {
    noFile: '文件不存在',
    missing: (what: string | number | null | undefined, target: string | number | null | undefined) =>
      `${what} ${target} 不存在`,
    composition: '合成',
    script: '脚本',
    noRoot: '缺少根合成：需要一个带 data-composition-id 的元素',
  },
  en: {
    noFile: "File doesn't exist",
    missing: (what: string | number | null | undefined, target: string | number | null | undefined) =>
      `${what} ${target} doesn't exist`,
    composition: 'Composition',
    script: 'Script',
    noRoot: 'Missing root composition: an element with data-composition-id is required',
  },
})
