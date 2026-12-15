import { bilingual } from '@dfs/contracts'

export const boardBarCopy = bilingual({
  zh: {
    refer: '引用到会话',
    only: '只看所选',
    showAll: '显示全部',
    clear: '取消选择',
    fold: '收起关联',
    prev: '往前翻',
    next: '往后翻',
    seconds: (n: number, mark: string) => `${mark}${n} 秒`,
  },
  en: {
    refer: 'Quote in chat',
    only: 'Only selected',
    showAll: 'Show all',
    clear: 'Clear selection',
    fold: 'Hide links',
    prev: 'Earlier',
    next: 'Later',
    seconds: (n: number, mark: string) => `${mark}${n} s`,
  },
})
