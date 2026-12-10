import { bilingual } from '@dfs/contracts'

export const toolImagesCopy = bilingual({
  zh: {
    nth: (value: string | number | null | undefined) => `第 ${value} 张`,
    viewLarge: '查看大图',
    previous: '上一张',
    next: '下一张',
    close: '关闭',
    viewLargeOf: (index: string | number | null | undefined) => `查看大图：${index}`,
  },
  en: {
    nth: (value: string | number | null | undefined) => `Image ${value}`,
    viewLarge: 'View larger',
    previous: 'Previous',
    next: 'Next',
    close: 'Close',
    viewLargeOf: (index: string | number | null | undefined) => `View larger: ${index}`,
  },
})
