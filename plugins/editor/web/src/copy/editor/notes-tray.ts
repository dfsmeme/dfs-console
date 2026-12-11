import { bilingual } from '@dfs/contracts'

export const notesTrayCopy = bilingual({
  zh: {
    jump: (time: string) => `跳到 ${time}`,
    removeAt: (index: number) => `删除第 ${index} 条`,
    fill: (count: number) => `填入对话（${count} 条）`,
    fillFailed: (error: string) => `填入对话失败：${error || '工作台无响应'}`,
  },
  en: {
    jump: (time: string) => `Jump to ${time}`,
    removeAt: (index: number) => `Delete note ${index}`,
    fill: (count: number) => `Add to chat (${count})`,
    fillFailed: (error: string) => `Couldn't add to the chat: ${error || "the console isn't responding"}`,
  },
})
