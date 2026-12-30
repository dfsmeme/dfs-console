import { bilingual } from '@dfs/contracts'

export const hostCopy = bilingual({
  zh: {
    needHostForProject: '需在工作台中打开素材库才能跳转到项目',
    needPanelForHandoff: '需在会话的工作面板中打开素材库才能引用到会话',
  },
  en: {
    needHostForProject: 'Open the asset library in the console to jump to a project',
    needPanelForHandoff: "Open the asset library in a chat's work panel to add assets to the chat",
  },
})
