import { bilingual } from '@dfs/contracts'

export const fileDropAreaCopy = bilingual({
  zh: {
    notAccepted: (names: string | number | null | undefined) => `类型不对，没收：${names}`,
    oneOnly: '这里一次只收一个文件，用了第一个',
  },
  en: {
    notAccepted: (names: string | number | null | undefined) => `Wrong file type, not added: ${names}`,
    oneOnly: 'This takes one file at a time. Used the first one',
  },
})
