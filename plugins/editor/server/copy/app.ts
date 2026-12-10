import { bilingual } from '@dfs/contracts'

export const appCopy = bilingual({
  zh: {
    cantOpenInstall: '工程无法打开，不能安装依赖',
    cantOpen: '工程无法打开',
    stillsNeedConsole: '在工作台中打开剪辑后可截图',
    defaultSettings: '单独运行时使用默认设置',
    needPath: '缺 path 或 repo',
    badRange: 'path、from、to、count 不对',
    noSettings: '没有设置',
    needObject: '要给一个 JSON 对象',
    installing: '正在安装',
    badFrame: 'composition、frame 不对',
    badPaths: 'paths 要是 public 里的路径列表',
  },
  en: {
    cantOpenInstall: "Can't open the project, so dependencies can't be installed",
    cantOpen: "Can't open the project",
    stillsNeedConsole: 'Open Editor in the console to take screenshots',
    defaultSettings: 'Running standalone with default settings',
    needPath: 'path or repo is missing',
    badRange: 'path, from, to or count is invalid',
    noSettings: 'No settings',
    needObject: 'A JSON object is required',
    installing: 'Installing',
    badFrame: 'composition or frame is invalid',
    badPaths: 'paths must be a list of paths in public',
  },
})
