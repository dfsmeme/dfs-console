import { bilingual } from '@dfs/contracts'

export const renderRoutesCopy = bilingual({
  zh: {
    cantOpen: '工程无法打开，不能出片',
    needFields: '缺少工程、合成或成片名',
    needEngine: '缺少工程的引擎和目录',
    listNeedConsole: '在工作台中打开剪辑后可读取合成列表',
  },
  en: {
    cantOpen: "Can't open the project, so it can't render",
    needFields: 'Project, composition or output name is missing',
    needEngine: "The project's engine and directory are missing",
    listNeedConsole: 'Open Editor in the console to read the composition list',
  },
})
