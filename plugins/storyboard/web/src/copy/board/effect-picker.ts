import { bilingual } from '@dfs/contracts'

export const effectPickerCopy = bilingual({
  zh: {
    reference: '参照效果',
    named: (name: string | number | null | undefined) => `《${name}》`,
    loading: '正在读取…',
    empty: '效果库里还没有效果',
    none: '不参照',
    noReference: '不参照效果',
    cantConnect: '无法连接效果库',
  },
  en: {
    reference: 'Reference effect',
    named: (name: string | number | null | undefined) => `"${name}"`,
    loading: 'Loading…',
    empty: 'No effects in the library yet',
    none: 'No reference',
    noReference: 'No reference effect',
    cantConnect: "Can't connect to the effect library",
  },
})
