import { bilingual } from '@dfs/contracts'

export const referCopy = bilingual({
  zh: {
    refer: '引用到对话',
    referFailed: '引用到对话失败',
    referred: '已填入对话',
    effectTitle: (name: string | number | null | undefined) => `效果 · ${name}`,
  },
  en: {
    refer: 'Add to chat',
    referFailed: "Couldn't add to chat",
    referred: 'Added to the chat',
    effectTitle: (name: string | number | null | undefined) => `Effect · ${name}`,
  },
})
