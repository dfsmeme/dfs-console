import { bilingual } from '@dfs/contracts'

export const viewerAppCopy = bilingual({
  zh: {
    notInstalled: '工程未安装依赖，在剪辑标签中安装后可查看',
    noRegister: (entry: string | number | null | undefined) => `${entry} 未调用 registerRoot()`,
    loadFailed: (message: string | number | null | undefined) => `工程代码载入失败：${message}`,
    openFailed: '打开工程失败',
    openSegment: '打开位置所在段',
    maybeRenamed: '可能已删除或重命名，放回原处后自动恢复',
    viewFile: '查看文件',
    noFile: '未指定文件',
    openFrom: '从时间线、素材库或助手给的链接打开',
    opening: (file: string | number | null | undefined) => `正在打开 ${file}…`,
  },
  en: {
    notInstalled: "The project's dependencies aren't installed. Install them in the Editor tab to view",
    noRegister: (entry: string | number | null | undefined) => `${entry} didn't call registerRoot()`,
    loadFailed: (message: string | number | null | undefined) => `Couldn't load the project code: ${message}`,
    openFailed: "Couldn't open the project",
    openSegment: 'Open the segment at the position',
    maybeRenamed: 'It may have been deleted or renamed. Put it back and it recovers automatically',
    viewFile: 'View file',
    noFile: 'No file specified',
    openFrom: 'Open from the timeline, the asset library or a link from the agent',
    opening: (file: string | number | null | undefined) => `Opening ${file}…`,
  },
})
