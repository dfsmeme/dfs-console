import { bilingual } from '@dfs/contracts'

export const viewStateCopy = bilingual({
  zh: {
    mayBeDeleted: (id: string | number | null | undefined) => `${id} 可能已删除`,
    mayBeDeletedPlain: '可能已删除',
  },
  en: {
    mayBeDeleted: (id: string | number | null | undefined) => `${id} may have been deleted`,
    mayBeDeletedPlain: 'may have been deleted',
  },
})
