import { bilingual } from '@dfs/contracts'

type Text = string | number | null | undefined

export const hostClientCopy = bilingual({
  zh: {
    noAssets: '无法连接素材库：需在工作台中打开镜头表',
    noStyles: '无法连接效果库：需在工作台中打开镜头表',
    noStoryboard: '无法连接分镜表：需在工作台中打开镜头表',
    notHosted: '不是由工作台启动',
    assetsFailed: (message: Text) => `无法连接素材库：${message}`,
    assetsBad: '素材库返回的格式有误',
    effectsBad: '效果库返回的格式有误',
    effectsFailed: (message: Text) => `无法连接效果库：${message}`,
    storyboardBad: '分镜表返回的格式有误',
    storyboardFailed: (message: Text) => `无法连接分镜表：${message}`,
  },
  en: {
    noAssets: "Can't connect to the asset library: open the shot list in the console",
    noStyles: "Can't connect to the effect library: open the shot list in the console",
    noStoryboard: "Can't connect to the storyboard: open the shot list in the console",
    notHosted: 'Not started by the console',
    assetsFailed: (message: Text) => `Can't connect to the asset library: ${message}`,
    assetsBad: 'The asset library returned an invalid format',
    effectsBad: 'The effect library returned an invalid format',
    effectsFailed: (message: Text) => `Can't connect to the effect library: ${message}`,
    storyboardBad: 'The storyboard returned an invalid format',
    storyboardFailed: (message: Text) => `Can't connect to the storyboard: ${message}`,
  },
})
