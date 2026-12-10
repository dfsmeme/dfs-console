import { bilingual } from '@dfs/contracts'

export const hostCopy = bilingual({
  zh: {
    needConsole: '在工作台中打开剪辑后可交给助手',
    silent: '工作台无响应',
    badReply: '工作台的回复格式错误',
    jumpNeedConsole: '在工作台中打开剪辑后可跳转',
  },
  en: {
    needConsole: 'Open Editor in the console to hand things to the agent',
    silent: "The console isn't responding",
    badReply: 'The console replied in an invalid format',
    jumpNeedConsole: 'Open Editor in the console to jump',
  },
})
