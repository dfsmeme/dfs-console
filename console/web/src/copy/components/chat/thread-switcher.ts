import { bilingual } from '@dfs/contracts'

export const threadSwitcherCopy = bilingual({
  zh: {
    newThread: '新对话',
    unsent: '未发送消息',
    listFailed: '对话列表读取失败：',
    loading: '正在读取…',
    retry: '重试',
  },
  en: {
    newThread: 'New chat',
    unsent: 'Unsent message',
    listFailed: "Couldn't load chats: ",
    loading: 'Loading…',
    retry: 'Retry',
  },
})
