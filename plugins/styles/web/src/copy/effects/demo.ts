import { bilingual } from '@dfs/contracts'

export const effectDemoCopy = bilingual({
  zh: {
    noPlace: '在会话里打开效果库，或在整理效果的会话里看演示',
    openFailed: '打开演示失败',
    title: (draft: boolean, name: string) => `${draft ? '试做' : '演示'}：${name || '效果'}`,
  },
  en: {
    noPlace: "Open the effect library in a chat, or watch the demo in the effect's curation chat",
    openFailed: "Couldn't open the demo",
    title: (draft: boolean, name: string) => `${draft ? 'Test' : 'Demo'}: ${name || 'Effect'}`,
  },
})
