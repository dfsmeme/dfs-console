import { bilingual } from '@dfs/contracts'

export const mainStyleCopy = bilingual({
  zh: {
    needConsole: '需在工作台中打开分镜',
    openFailed: '打开风格页失败',
    open: '打开风格页',
    openName: (name: string | number | null | undefined) => `打开风格页 ${name}`,
    remove: '移除',
    removeMain: (name: string | number | null | undefined) => `移除主风格 ${name}`,
    pick: '选择主风格',
    cantConnect: '无法连接风格库',
    noMain: '不用主风格',
    search: '搜索名字和描述',
    noMatch: '没有匹配项',
    noStyles: '暂无风格',
  },
  en: {
    needConsole: 'Open the storyboard in the console',
    openFailed: "Couldn't open the style page",
    open: 'Open style page',
    openName: (name: string | number | null | undefined) => `Open style page ${name}`,
    remove: 'Remove',
    removeMain: (name: string | number | null | undefined) => `Remove main style ${name}`,
    pick: 'Choose main style',
    cantConnect: "Can't connect to the style library",
    noMain: 'No main style',
    search: 'Search names and descriptions',
    noMatch: 'No matches',
    noStyles: 'No styles yet',
  },
})
