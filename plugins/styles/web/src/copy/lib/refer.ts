import { bilingual } from '@dfs/contracts'

export const referCopy = bilingual({
  zh: {
    refer: '引用到会话',
    referFailed: '引用到会话失败',
    effectTitle: (name: string | number | null | undefined) => `效果 · ${name}`,
  },
  en: {
    refer: 'Add to chat',
    referFailed: "Couldn't add to chat",
    effectTitle: (name: string | number | null | undefined) => `Effect · ${name}`,
  },
})
