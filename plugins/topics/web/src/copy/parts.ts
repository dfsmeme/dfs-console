import { bilingual } from '@dfs/contracts'

export const partsCopy = bilingual({
  zh: {
    handOff: { outlines: '交给助手写三份大纲', research: '交给助手取材' },
    again: { outlines: '再写三份', research: '继续取材' },
    running: { outlines: '正在写大纲…', research: '正在取材…' },
    waiting: '等待批准或回答',
    open: '打开会话',
    handOffFailed: '交给助手',
    openFailed: '打开会话',
  },
  en: {
    handOff: { outlines: 'Send to agent for three outlines', research: 'Send to agent for research' },
    again: { outlines: 'Write three more', research: 'Continue research' },
    running: { outlines: 'Writing outlines…', research: 'Researching…' },
    waiting: 'Waiting for reply',
    open: 'Open chat',
    handOffFailed: 'Send to agent',
    openFailed: 'Open chat',
  },
})
