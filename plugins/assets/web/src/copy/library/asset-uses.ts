import { bilingual } from '@dfs/contracts'

export const assetUsesCopy = bilingual({
  zh: {
    library: '素材库',
    loading: '正在查找使用位置…',
    inUse: '仍在使用：',
    count: (name: string, count: number) => `${name} ${count} 个`,
    counts: (parts: string[]) => parts.join('、'),
    unanswered: (names: string) => `未能核实使用情况：${names}`,
    missing: (name: string) => `${name}（未安装）`,
  },
  en: {
    library: 'Asset library',
    loading: 'Checking usage…',
    inUse: 'Still used by:',
    count: (name: string, count: number) => `${name} × ${count}`,
    counts: (parts: string[]) => parts.join(', '),
    unanswered: (names: string) => `Couldn’t verify usage: ${names}`,
    missing: (name: string) => `${name} (not installed)`,
  },
})
