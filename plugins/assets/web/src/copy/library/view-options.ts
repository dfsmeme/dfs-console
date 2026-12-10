import { bilingual } from '@dfs/contracts'

export const viewOptionsCopy = bilingual({
  zh: {
    sortName: '名字',
    sortAdded: '添加时间',
    sortSize: '大小',
    aToZ: '从 A 到 Z',
    zToA: '从 Z 到 A',
    newest: '从新到旧',
    oldest: '从旧到新',
    largest: '从大到小',
    smallest: '从小到大',
    cards: '卡片',
    list: '列表',
    noGroups: '不分组',
    byKind: '按种类',
    sortTitle: (sort: string | number | null | undefined, order: string | number | null | undefined) =>
      `${sort}，${order}`,
    display: '显示方式',
    groupedByKind: '，按种类分组',
    sortBy: (prefs: string | number | null | undefined, grouped: string | number | null | undefined) =>
      `排序：${prefs}${grouped}`,
    sort: '排序',
    group: '分组',
  },
  en: {
    sortName: 'Name',
    sortAdded: 'Date added',
    sortSize: 'Size',
    aToZ: 'A to Z',
    zToA: 'Z to A',
    newest: 'Newest first',
    oldest: 'Oldest first',
    largest: 'Largest first',
    smallest: 'Smallest first',
    cards: 'Cards',
    list: 'List',
    noGroups: 'No grouping',
    byKind: 'By kind',
    sortTitle: (sort: string | number | null | undefined, order: string | number | null | undefined) =>
      `${sort}, ${order}`,
    display: 'Display',
    groupedByKind: ', grouped by kind',
    sortBy: (prefs: string | number | null | undefined, grouped: string | number | null | undefined) =>
      `Sort: ${prefs}${grouped}`,
    sort: 'Sort',
    group: 'Group',
  },
})
