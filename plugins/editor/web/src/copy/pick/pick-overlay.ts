import { bilingual } from '@dfs/contracts'

export const pickOverlayCopy = bilingual({
  zh: {
    pickElement: '选择画面中的元素',
    mode: '选择模式',
    exit: '退出',
    area: '选中区域',
    fillFailed: (error: string) => `填入对话失败：${error || '工作台无响应'}`,
  },
  en: {
    pickElement: 'Select an element in the frame',
    mode: 'Selection mode',
    exit: 'Exit',
    area: 'Selected area',
    fillFailed: (error: string) => `Couldn't add to the chat: ${error || "the console isn't responding"}`,
  },
})
