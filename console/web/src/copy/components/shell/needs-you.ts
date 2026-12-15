import { bilingual } from '@dfs/contracts'

export const needsYouCopy = bilingual({
  zh: {
    title: '等你处理',
    empty: '暂无待处理会话',
    railLabel: (count: number) => `等你处理 ${count} 个`,
    child: '↳ ',
    rest: (count: number) => `还有 ${count} 个`,
    more: '等你处理的操作',
    rowMore: '更多操作',
    allSeen: '全部标为已看',
    dismiss: '知道了',
    dismissFailed: '没能标为知道了',
  },
  en: {
    title: 'Needs you',
    empty: 'Nothing needs your attention',
    railLabel: (count: number) => `Needs you: ${count}`,
    child: '↳ ',
    rest: (count: number) => `${count} more`,
    more: 'Needs-you actions',
    rowMore: 'More actions',
    allSeen: 'Mark all as viewed',
    dismiss: 'Got it',
    dismissFailed: "Couldn't dismiss",
  },
})
