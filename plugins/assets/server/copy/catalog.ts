import { bilingual } from '@dfs/contracts'

export const catalogCopy = bilingual({
  zh: {
    emptyName: '名字不能为空',
    badKind: '种类无效',
    missing: '素材不存在',
    stillUsed: (names: string | number | null | undefined) => `${names} 仍在使用这个素材，需先从项目中移除`,
    deleteFailed: '删除失败，稍后重试',
  },
  en: {
    emptyName: "The name can't be empty",
    badKind: 'Invalid kind',
    missing: 'Asset not found',
    stillUsed: (names: string | number | null | undefined) =>
      `${names} still use this asset. Remove it from those projects first`,
    deleteFailed: "Couldn't delete. Try again later",
  },
})
