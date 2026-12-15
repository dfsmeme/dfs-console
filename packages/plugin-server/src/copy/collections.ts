import { bilingual } from '@dfs/contracts'

export const collectionsCopy = bilingual({
  zh: {
    emptyName: '名字不能为空',
    exists: (name: string) => `已有合集「${name}」`,
    missing: '合集已不存在',
  },
  en: {
    emptyName: "The name can't be empty",
    exists: (name: string) => `There is already a collection named “${name}”`,
    missing: 'The collection no longer exists',
  },
})
