import { bilingual } from '@dfs/contracts'

export const storeCopy = bilingual({
  zh: {
    staleMail: '子任务写回状态已变化，请核对原对话',
    newThread: '新会话',
  },
  en: {
    staleMail: 'Subtask delivery changed. Check the original chat.',
    newThread: 'New chat',
  },
})
