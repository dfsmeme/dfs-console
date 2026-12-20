import { bilingual } from '@dfs/contracts'

export const assetCardsCopy = bilingual({
  zh: {
    notAsset: '不是素材卡片',
    noLibrary: '未安装素材插件',
    notRunning: (name: string, reason: string) => `${name}插件未启动${reason ? `：${reason}` : ''}`,
    badAnswer: (name: string) => `${name}插件响应格式无效`,
    unreachable: (name: string, reason: string) => `${name}插件未响应：${reason}`,
    gone: '素材库中已无此素材',
    notSent: (title: string, error: string) => `「${title}」未发送：${error}。解决问题后重新发送，或移除该卡片`,
    toolsDown: (name: string, error: string) => `${name}插件工具不可用，消息未发送：${error}。稍后重新发送`,
    afterTurn: '会话需要更新工具，本轮结束后可发送',
  },
  en: {
    notAsset: 'Not an asset card',
    noLibrary: 'The Assets plugin is not installed',
    notRunning: (name: string, reason: string) => `The ${name} plugin is not running${reason ? `: ${reason}` : ''}`,
    badAnswer: (name: string) => `The ${name} plugin returned an invalid response`,
    unreachable: (name: string, reason: string) => `The ${name} plugin did not answer: ${reason}`,
    gone: 'This asset is no longer in the asset library',
    notSent: (title: string, error: string) =>
      `"${title}" was not sent: ${error}. Fix it and press Send to retry, or remove this card`,
    toolsDown: (name: string, error: string) =>
      `The ${name} plugin's tools are unavailable, so nothing was sent: ${error}. Press Send to retry later`,
    afterTurn: 'This chat needs updated tools. Send after the current turn ends',
  },
})
