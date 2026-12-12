import { bilingual } from '@dfs/contracts'

export const trayCopy = bilingual({
  zh: {
    referenceName: (name: string | number | null | undefined) => ` · 参照《${name}》`,
    removeAt: (value: string | number | null | undefined) => `删除第 ${value} 条`,
    fillPrefix: '填入对话（',
    fillSuffix: '条）',
  },
  en: {
    referenceName: (name: string | number | null | undefined) => ` · reference "${name}"`,
    removeAt: (value: string | number | null | undefined) => `Delete note ${value}`,
    fillPrefix: 'Add to chat (',
    fillSuffix: ')',
  },
})
