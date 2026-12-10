import { bilingual } from '@dfs/contracts'

export const usageCopy = bilingual({
  zh: {
    staleTitle: (n: number) => `资料已换新版本，${n} 节点名的资料已不存在`,
    exampleCount: (n: number) => `示例 ${n} 个`,
    stagesFailed: '环节读取失败：',
    empty: '用法为空',
    noPlugin: '没有插件声明',
    goneColon: '资料中已不存在：',
  },
  en: {
    staleTitle: (n: number) => `Materials have a new version. ${n} sections name materials that no longer exist`,
    exampleCount: (n: number) => `Examples: ${n}`,
    stagesFailed: "Couldn't load stages: ",
    empty: 'Usage is empty',
    noPlugin: 'No plugin declares this',
    goneColon: 'No longer in the materials: ',
  },
})
