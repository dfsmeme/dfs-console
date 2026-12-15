import { bilingual } from '@dfs/contracts'

export const noteBoxCopy = bilingual({
  zh: {
    needNote: '请先填写修改意见',
    saved: '已记下',
    save: '记下',
    close: '关闭',
    note: '修改意见',
    phrases: '快捷短语',
    saveFailed: (error: string) => `记下失败：${error || '工作台无响应'}`,
  },
  en: {
    needNote: 'Write a change note first',
    saved: 'Saved',
    save: 'Save note',
    close: 'Close',
    note: 'Change note',
    phrases: 'Quick phrases',
    saveFailed: (error: string) => `Couldn't save note: ${error || "the console isn't responding"}`,
  },
})
