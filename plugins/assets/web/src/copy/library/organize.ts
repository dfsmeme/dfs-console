import { bilingual } from '@dfs/contracts'

export const organizeCopy = bilingual({
  zh: {
    saved: '合集已保存',
    takenOut: (count: number, name: string) => `${count} 个已移出「${name}」`,
    assetsStay: '里面的素材还在素材库',
    rename: '重命名',
    delete: '删除合集',
    collections: '所在合集',
  },
  en: {
    saved: 'Collections saved',
    takenOut: (count: number, name: string) => `${count} removed from “${name}”`,
    assetsStay: 'Its assets stay in the asset library',
    rename: 'Rename',
    delete: 'Delete collection',
    collections: 'Collections',
  },
})
