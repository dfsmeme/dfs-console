import { bilingual } from '@dfs/contracts'

export const checkpointsCopy = bilingual({
  zh: {
    notRecorded: '本轮未开始记录',
    notReady: '本轮的改动尚未整理完成',
    alreadyUndone: '本轮已撤销',
  },
  en: {
    notRecorded: "This turn wasn't recorded",
    notReady: "This turn's changes are still being collected",
    alreadyUndone: 'This turn has been undone',
  },
})
