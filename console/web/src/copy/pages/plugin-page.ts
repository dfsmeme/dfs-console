import { bilingual } from '@dfs/contracts'

export const pluginPageCopy = bilingual({
  zh: {
    noFullPage: '不能整页打开',
    panelOnly: (name: string | number | null | undefined) => `${name}只能在项目的工作面板中使用`,
    notFound: '插件不存在',
    notFoundDesc: '插件未安装，或只能在项目的工作面板中打开',
    opening: '正在打开…',
  },
  en: {
    noFullPage: "Can't open as a full page",
    panelOnly: (name: string | number | null | undefined) => `${name} can only be used in a project's work panel`,
    notFound: 'Plugin not found',
    notFoundDesc: "The plugin isn't installed, or it can only be opened in a project's work panel",
    opening: 'Opening…',
  },
})
