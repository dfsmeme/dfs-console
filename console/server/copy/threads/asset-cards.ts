import { bilingual } from '@dfs/contracts'

export const assetCardsCopy = bilingual({
  zh: {
    notAsset: '不是素材卡片',
    noLibrary: '没有装素材插件',
    notRunning: (name: string, reason: string) => `${name}插件没有起来${reason ? `：${reason}` : ''}`,
    badAnswer: (name: string) => `${name}插件的回答看不懂`,
    unreachable: (name: string, reason: string) => `${name}插件没有回话：${reason}`,
    gone: '素材库里已经没有这个素材',
    notSent: (title: string, error: string) => `「${title}」没有发出：${error}。处理好后点发送重试，或移除这张卡片`,
    toolsDown: (name: string, error: string) => `${name}插件的工具用不了，没有发出：${error}。稍后点发送重试`,
    afterTurn: '这个会话要换上新的工具，等这一轮结束再发',
  },
  en: {
    notAsset: 'Not an asset card',
    noLibrary: 'The Assets plugin is not installed',
    notRunning: (name: string, reason: string) => `The ${name} plugin is not running${reason ? `: ${reason}` : ''}`,
    badAnswer: (name: string) => `The ${name} plugin gave an unreadable answer`,
    unreachable: (name: string, reason: string) => `The ${name} plugin did not answer: ${reason}`,
    gone: 'This asset is no longer in the asset library',
    notSent: (title: string, error: string) =>
      `"${title}" was not sent: ${error}. Fix it and press Send to retry, or remove this card`,
    toolsDown: (name: string, error: string) =>
      `The ${name} plugin's tools are unavailable, so nothing was sent: ${error}. Press Send to retry later`,
    afterTurn: 'This conversation needs its tools rebuilt; send after this turn ends',
  },
})
