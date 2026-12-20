import { bilingual } from '@dfs/contracts'

export const fileDropAreaCopy = bilingual({
  zh: {
    notAccepted: (names: string | number | null | undefined) => `不支持该文件类型，未添加：${names}`,
    oneOnly: '一次只能添加一个文件，已选用第一个符合要求的文件',
  },
  en: {
    notAccepted: (names: string | number | null | undefined) => `Unsupported file type. Skipped: ${names}`,
    oneOnly: 'Only one file allowed. Selected the first supported file',
  },
})
