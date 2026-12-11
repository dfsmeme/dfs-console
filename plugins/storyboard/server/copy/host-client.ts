import { bilingual } from '@dfs/contracts'

export const hostClientCopy = bilingual({
  zh: {
    noAssets: '无法连接素材库：需在工作台中打开分镜',
    noStyles: '无法连接风格库：需在工作台中打开分镜',
    notHosted: '不是由工作台启动',
    assetsFailed: (message: string | number | null | undefined) => `无法连接素材库：${message}`,
    assetsBad: '素材库返回的格式有误',
    stylesBad: '风格库返回的格式有误',
    stylesFailed: (message: string | number | null | undefined) => `无法连接风格库：${message}`,
    stylesDown: '无法连接风格库',
    effectsBad: '效果库返回的格式有误',
    effectsFailed: (message: string | number | null | undefined) => `无法连接效果库：${message}`,
    noClimb: '读不到爬坡：需在工作台中打开分镜',
    consoleBad: (status: string | number | null | undefined) => `工作台响应异常（状态 ${status}）`,
  },
  en: {
    noAssets: "Can't connect to the asset library: open the storyboard in the console",
    noStyles: "Can't connect to the style library: open the storyboard in the console",
    notHosted: 'Not started by the console',
    assetsFailed: (message: string | number | null | undefined) => `Can't connect to the asset library: ${message}`,
    assetsBad: 'The asset library returned an invalid format',
    stylesBad: 'The style library returned an invalid format',
    stylesFailed: (message: string | number | null | undefined) => `Can't connect to the style library: ${message}`,
    stylesDown: "Can't connect to the style library",
    effectsBad: 'The effect library returned an invalid format',
    effectsFailed: (message: string | number | null | undefined) => `Can't connect to the effect library: ${message}`,
    noClimb: "Can't read the climb: open the storyboard in the console",
    consoleBad: (status: string | number | null | undefined) => `The console responded unexpectedly (status ${status})`,
  },
})
