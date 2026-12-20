import { bilingual } from '@dfs/contracts'

export const organizeCopy = bilingual({
  zh: {
    saved: '合集已保存',
    takenOut: (count: number, name: string) => `${count} 个已移出「${name}」`,
    itemsStay: '合集中的风格和效果仍保留在风格库中',
    rename: '重命名',
    delete: '删除合集',
    collections: '所在合集',
  },
  en: {
    saved: 'Collections saved',
    takenOut: (count: number, name: string) => `${count} removed from “${name}”`,
    itemsStay: 'Its styles and effects stay in the style library',
    rename: 'Rename',
    delete: 'Delete collection',
    collections: 'Collections',
  },
})
