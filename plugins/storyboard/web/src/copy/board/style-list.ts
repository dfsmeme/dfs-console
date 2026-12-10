import { bilingual } from '@dfs/contracts'

export const styleListCopy = bilingual({
  zh: {
    fromLibrary: '风格库中的风格',
    brand: '品牌',
    deleted: '已删除',
    loadFailed: '读取失败',
    reorder: '调整风格顺序',
    reorderOne: (style: string | number | null | undefined, value: string | number | null | undefined) =>
      `调整 ${style} 的顺序，当前第 ${value}`,
    remove: '移除',
    removeStyle: (style: string | number | null | undefined) => `移除风格 ${style}`,
    removeShort: '移除风格',
    add: '添加',
    fromBoard: '整份',
    fromPanel: '本条',
    notes: '风格描述',
    main: '主风格',
    fullFailed: '全文读取失败',
    unsureBrand: '，无法确定是否为品牌风格',
  },
  en: {
    fromLibrary: 'Styles in the style library',
    brand: 'Brand',
    deleted: 'Deleted',
    loadFailed: "Couldn't load",
    reorder: 'Reorder styles',
    reorderOne: (style: string | number | null | undefined, value: string | number | null | undefined) =>
      `Reorder ${style}, currently ${value}`,
    remove: 'Remove',
    removeStyle: (style: string | number | null | undefined) => `Remove style ${style}`,
    removeShort: 'Remove style',
    add: 'Add',
    fromBoard: 'Whole storyboard',
    fromPanel: 'This panel',
    notes: 'Style notes',
    main: 'Main style',
    fullFailed: "Couldn't load the full text",
    unsureBrand: ", so it's unclear whether it's a brand style",
  },
})
