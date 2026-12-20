import { bilingual } from '@dfs/contracts'

export const cellEditCopy = bilingual({
  zh: {
    viewLatest: '查看最新版本',
    keepLocal: '保留本地修改',
    discard: '放弃',
    save: '保存',
    saving: '正在保存…',
    labelValue: (field: string | number | null | undefined, value: string | number | null | undefined) =>
      `${field}：${value}`,
  },
  en: {
    viewLatest: 'View latest version',
    keepLocal: 'Keep local edits',
    discard: 'Discard',
    save: 'Save',
    saving: 'Saving…',
    labelValue: (field: string | number | null | undefined, value: string | number | null | undefined) =>
      `${field}: ${value}`,
  },
})
