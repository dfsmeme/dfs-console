import { bilingual } from '@dfs/contracts'
export const reviewCopy = bilingual({
  zh: {
    count: (count: number) => `已记下 · 意见共 ${count} 条`,
    claim: (count: number) => `把旧托盘的 ${count} 条意见认领到当前会话`,
    limited: '存储空间不足，只保留文字和位置',
    failed: '意见保存失败',
    missing: '附图失败，已保留文字和位置',
  },
  en: {
    count: (count: number) => `Saved · ${count} ${count === 1 ? 'note' : 'notes'} in this chat`,
    claim: (count: number) => `Import ${count} unassigned notes into this chat`,
    limited: 'Storage low. Only text and locations were saved',
    failed: 'Couldn’t save note',
    missing: 'Couldn’t attach the image. Text and location retained',
  },
})
