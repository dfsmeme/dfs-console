import { bilingual } from '@dfs/contracts'

export const viewOpenCopy = bilingual({
  zh: {
    pluginsNotLoaded: '尚未读取到此项目的插件，请稍后重试',
    noWindow: (plugin: string | number | null | undefined, window: string | number | null | undefined) =>
      `${plugin} 没有名为 ${window} 的窗口`,
    needsParam: (name: string | number | null | undefined, key: string | number | null | undefined) =>
      `打开${name}需要参数 ${key}`,
    noPlugin: (plugin: string | number | null | undefined) => `没有名为 ${plugin} 的插件`,
    threadPanelOnly: (plugin: string | number | null | undefined) => `${plugin} 只能在对话的工作面板中打开`,
    needsProject: '打开项目插件需要指定项目',
    notInPanel: (plugin: string | number | null | undefined) => `${plugin} 不能在工作面板中打开`,
    noThread: '对话不存在：链接可能有误',
    noProject: '工程不存在：链接可能有误，或工程已移除',
    badLocate: '链接的定位参数格式错误（view= 后应为 键=值 的查询串）',
    threadsNotLoaded: '尚未读取到对话列表，请稍后重试',
  },
  en: {
    pluginsNotLoaded: "This project's plugins haven't loaded yet. Try again in a moment",
    noWindow: (plugin: string | number | null | undefined, window: string | number | null | undefined) =>
      `${plugin} has no window named ${window}`,
    needsParam: (name: string | number | null | undefined, key: string | number | null | undefined) =>
      `Opening ${name} needs the parameter ${key}`,
    noPlugin: (plugin: string | number | null | undefined) => `No plugin named ${plugin}`,
    threadPanelOnly: (plugin: string | number | null | undefined) => `${plugin} can only open in a chat's work panel`,
    needsProject: 'Opening a project plugin needs a project',
    notInPanel: (plugin: string | number | null | undefined) => `${plugin} can't open in the work panel`,
    noThread: 'Chat not found. The link may be wrong',
    noProject: 'Project not found. The link may be wrong, or the project was removed',
    badLocate: "The link's locate parameter is malformed (view= should be followed by a key=value query string)",
    threadsNotLoaded: "The chat list hasn't loaded yet. Try again in a moment",
  },
})
