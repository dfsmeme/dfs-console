import { bilingual } from '@dfs/contracts'

export const effectsCopy = bilingual({
  zh: {
    noStyles: '无法连接效果库：需在工作台中打开剪辑',
    badFormat: '效果库返回的格式错误',
    failed: (message: string | number | null | undefined) => `无法连接效果库：${message}`,
  },
  en: {
    noStyles: "Can't connect to the effect library. Open the editor in the console",
    badFormat: 'The effect library returned an invalid format',
    failed: (message: string | number | null | undefined) => `Can't connect to the effect library: ${message}`,
  },
})
