import { bilingual } from '@dfs/contracts'

export const pickOverlayCopy = bilingual({
  zh: {
    pickElement: '选择画面中的元素',
    mode: '选择模式',
    exit: '退出',
    area: '选中区域',
    saveFailed: (error: string) => `记下失败：${error || '工作台无响应'}`,
  },
  en: {
    pickElement: 'Select an element in the frame',
    mode: 'Selection mode',
    exit: 'Exit',
    area: 'Selected area',
    saveFailed: (error: string) => `Couldn't save note: ${error || "the console isn't responding"}`,
  },
})
