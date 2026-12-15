import { bilingual } from '@dfs/contracts'

export const projectItemsCopy = bilingual({
  zh: {
    failed: '书签没存上',
    gone: '它已经不存在了',
    quoted: '已引用到会话',
    quoteFailed: '没引用上',
    noConversation: '会话没打开，稍后再试',
  },
  en: {
    failed: "Couldn't save the bookmark",
    gone: 'It no longer exists',
    quoted: 'Added to chat',
    quoteFailed: "Couldn't quote it",
    noConversation: "The chat didn't open. Try again later",
  },
})
