import { bilingual } from '@dfs/contracts'

type Text = string | number | null | undefined

export const shotRangesCopy = bilingual({
  zh: {
    range: (first: string, last: string) => `${first}–${last}`,
    one: (code: string) => code,
    none: '未落入镜头',
    open: (label: Text) => `在镜头表中打开 ${label}`,
    linkedTo: (what: Text) => `${what} 对应的镜头`,
    count: (n: number) => `${n} 个`,
    locate: (code: Text) => `在镜头表中定位 ${code}`,
    pickAll: '全选',
    needConsole: '需在工作台中打开分镜',
    openFailed: '打开镜头表失败',
  },
  en: {
    range: (first: string, last: string) => `${first}–${last}`,
    one: (code: string) => code,
    none: 'Not in any shot',
    open: (label: Text) => `Open ${label} in the shot list`,
    linkedTo: (what: Text) => `Shots linked to ${what}`,
    count: (n: number) => `${n}`,
    locate: (code: Text) => `Go to ${code} in the shot list`,
    pickAll: 'Select all',
    needConsole: 'Open the storyboard in the console',
    openFailed: "Couldn't open the shot list",
  },
})
