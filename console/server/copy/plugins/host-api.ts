import { bilingual } from '@dfs/contracts'

export const hostApiCopy = bilingual({
  zh: {
    badToken: '插件令牌不对：只有工作台启动的插件能用 /host/ 的接口',
    ownProject: '跟着项目的插件只能调自己这个项目的插件和全局插件',
    createdProjectOnly: '只有跟着项目的插件能声明建了东西：工作台按项目找是哪个会话建的',
    threadMissing: '会话不存在',
    ownThreads: '跟着项目的插件只能读、写自己这个项目的会话',
    noOrchestrator: '工作台没有开子会话的功能',
    ownWindows: '卡片只能用这个插件自己的窗口',
    generateGlobal: '只有全局插件能请工作台生成内容',
    videoStoryboardOnly: '只有项目的分镜表能用视频平台',
    noPlugin: (pluginId: string | number | null | undefined) => `没有叫 ${pluginId} 的插件`,
    globalPath: (name: string | number | null | undefined, pluginId: string | number | null | undefined) =>
      `${name}是全局插件，路径是 /host/plugins/${pluginId}/…`,
    projectPath: (name: string | number | null | undefined, pluginId: string | number | null | undefined) =>
      `${name}跟着项目，路径是 /host/projects/<项目>/plugins/${pluginId}/…`,
    startFailed: (name: string | number | null | undefined, message: string | number | null | undefined) =>
      `${name}起不来：${message}`,
    notRunning: (name: string | number | null | undefined, value: string | number | null | undefined) =>
      `${name}没有运行${value}`,
    reason: (reason: string | number | null | undefined) => `：${reason}`,
  },
  en: {
    generateGlobal: 'Only global plugins can ask the console to generate content',
    badToken: 'Invalid plugin token: only plugins started by the console can use /host/',
    ownProject: 'Project plugins can only call plugins of their own project and global plugins',
    createdProjectOnly:
      'Only project plugins can declare created items: the console finds the chat that created them by project',
    threadMissing: 'Chat not found',
    ownThreads: 'Project plugins can only read and write chats of their own project',
    noOrchestrator: 'Child chats are not available in this console',
    ownWindows: "Cards can only use this plugin's own windows",
    videoStoryboardOnly: "Only a project's storyboard can use the video platform",
    noPlugin: (pluginId: string | number | null | undefined) => `No plugin named ${pluginId}`,
    globalPath: (name: string | number | null | undefined, pluginId: string | number | null | undefined) =>
      `${name} is a global plugin. Its path is /host/plugins/${pluginId}/…`,
    projectPath: (name: string | number | null | undefined, pluginId: string | number | null | undefined) =>
      `${name} is a project plugin. Its path is /host/projects/<project>/plugins/${pluginId}/…`,
    startFailed: (name: string | number | null | undefined, message: string | number | null | undefined) =>
      `${name} can't start: ${message}`,
    notRunning: (name: string | number | null | undefined, value: string | number | null | undefined) =>
      `${name} isn't running${value}`,
    reason: (reason: string | number | null | undefined) => `: ${reason}`,
  },
})
