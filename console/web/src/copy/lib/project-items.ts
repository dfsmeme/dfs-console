import { bilingual } from '@dfs/contracts'

export const projectItemsCopy = bilingual({
  zh: {
    failed: '书签保存失败',
    gone: '项目内容已不存在',
    quoted: '已引用到会话',
    quoteFailed: '引用失败',
    noConversation: '会话尚未打开，请稍后重试',
  },
  en: {
    failed: "Couldn't save the bookmark",
    gone: 'Item no longer exists',
    quoted: 'Added to chat',
    quoteFailed: 'Couldn’t add to chat',
    noConversation: 'Chat not open. Try again later',
  },
})
