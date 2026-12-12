import { bilingual } from '@dfs/contracts'

export const unreadCopy = bilingual({
  zh: {
    mark: '已改',
    changed: '助手改了',
    added: '助手新加',
    unknown: '助手改过',
    sinceSeen: '上次看过以后',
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
