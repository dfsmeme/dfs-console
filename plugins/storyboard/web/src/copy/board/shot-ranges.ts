import { bilingual } from '@dfs/contracts'

type Text = string | number | null | undefined

export const shotRangesCopy = bilingual({
  zh: {
    range: (first: Text, last: Text) => `第 ${first}–${last} 个镜头`,
    one: (number: Text) => `第 ${number} 个镜头`,
    none: '未落入镜头',
    open: (label: Text) => `在镜头表里打开${label}`,
    needConsole: '需在工作台中打开分镜',
    openFailed: '没能打开镜头表',
  },
  en: {
    range: (first: Text, last: Text) => `Shots ${first}–${last}`,
    one: (number: Text) => `Shot ${number}`,
    none: 'Not in any shot',
    open: (label: Text) => `Open ${label} in the shot list`,
    needConsole: 'Open the storyboard in the console',
    openFailed: "Couldn't open the shot list",
  },
})
