import { bilingual } from '@dfs/contracts'

export const noteBoxCopy = bilingual({
  zh: {
    needNote: '请先填写修改意见',
    filled: '已填入对话',
    close: '关闭',
    note: '修改意见',
    phrases: '快捷短语',
    fill: '填入对话',
    fillFailed: (error: string) => `填入对话失败：${error || '工作台无响应'}`,
  },
  en: {
    needNote: 'Write a change note first',
    filled: 'Added to the chat',
    close: 'Close',
    note: 'Change note',
    phrases: 'Quick phrases',
    fill: 'Add to chat',
    fillFailed: (error: string) => `Couldn't add to the chat: ${error || "the console isn't responding"}`,
  },
})
