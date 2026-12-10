import { bilingual } from '@dfs/contracts'

export const tableCellsCopy = bilingual({
  zh: {
    labelValue: (field: string | number | null | undefined, value: string | number | null | undefined) =>
      `${field}：${value}`,
    collapse: '收起',
    expand: '展开全文',
  },
  en: {
    labelValue: (field: string | number | null | undefined, value: string | number | null | undefined) =>
      `${field}: ${value}`,
    collapse: 'Collapse',
    expand: 'Show all',
  },
})
