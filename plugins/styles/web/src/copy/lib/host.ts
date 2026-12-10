import { bilingual } from '@dfs/contracts'

export const hostCopy = bilingual({
  zh: {
    needConsole: '需在工作台中打开风格',
    noResponse: '工作台无响应',
    needPanel: '需在对话的工作面板中打开风格才能交给助手',
    badReply: '工作台回的格式不对',
  },
  en: {
    needConsole: 'Open Styles in the console',
    noResponse: "The console isn't responding",
    needPanel: "Open Styles in a chat's work panel to hand it to the agent",
    badReply: 'The console replied in an unexpected format',
  },
})
