import { bilingual } from '@dfs/contracts'

export const threadSwitcherCopy = bilingual({
  zh: {
    running: '运行中',
    waiting: '等待回应',
    newThread: '新对话',
    thread: '对话',
    waitingCount: (waiting: number) => `${waiting} 个对话等待回应`,
    runningCount: (running: number) => `${running} 个对话运行中`,
    sep: '，',
  },
  en: {
    running: 'Running',
    waiting: 'Waiting',
    newThread: 'New chat',
    thread: 'Chat',
    waitingCount: (waiting: number) => `${waiting} ${waiting === 1 ? 'thread' : 'threads'} waiting`,
    runningCount: (running: number) => `${running} ${running === 1 ? 'thread' : 'threads'} running`,
    sep: ', ',
  },
})
