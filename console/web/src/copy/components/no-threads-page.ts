import { bilingual } from '@dfs/contracts'

export const noThreadsPageCopy = bilingual({
  zh: {
    noThreads: (project: string) => `${project} 暂无会话`,
    newThread: '新会话',
  },
  en: {
    noThreads: (project: string) => `No chats in ${project} yet`,
    newThread: 'New chat',
  },
})
