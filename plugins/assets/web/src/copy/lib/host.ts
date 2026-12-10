import { bilingual } from '@dfs/contracts'

export const hostCopy = bilingual({
  zh: {
    noResponse: '工作台无响应',
    needHostForProject: '需在工作台中打开素材库才能跳转到工程',
    needPanelForHandoff: '需在对话的工作面板中打开素材库才能交给助手',
  },
  en: {
    noResponse: "The console isn't responding",
    needHostForProject: 'Open the asset library in the console to jump to a project',
    needPanelForHandoff: "Open the asset library in a conversation's work panel to hand assets to the agent",
  },
})
