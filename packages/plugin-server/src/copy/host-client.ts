import { bilingual } from '@dfs/contracts'

type Text = string | number | null | undefined

export const hostClientCopy = bilingual({
  zh: {
    notHosted: '不是由工作台启动',
    assetsFailed: (message: Text) => `无法连接素材库：${message}`,
    assetsBad: '素材库返回的格式有误',
  },
  en: {
    notHosted: 'Not started by the console',
    assetsFailed: (message: Text) => `Can't connect to the asset library: ${message}`,
    assetsBad: 'The asset library returned an invalid format',
  },
})
