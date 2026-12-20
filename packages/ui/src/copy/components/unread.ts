import { bilingual } from '@dfs/contracts'

export const unreadCopy = bilingual({
  zh: {
    mark: '已改',
    changed: '助手已修改',
    added: '助手已添加',
    unknown: '助手已修改',
    sinceSeen: '自上次查看以来',
    edited: '已修改',
    empty: '（空）',
  },
  en: {
    mark: 'Changed',
    changed: 'Changed by agent',
    added: 'Added by agent',
    unknown: 'Changed by agent',
    sinceSeen: 'Since last viewed',
    edited: 'Changed',
    empty: '(empty)',
  },
})
