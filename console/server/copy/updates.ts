import { bilingual } from '@dfs/contracts'

export const updatesCopy = bilingual({
  zh: {
    desktopOnly: '只有桌面程序的发布版自己查新版本',
    manualOnly: '这个安装包不能自己换新版本，去发布页下载',
    notReady: '新版本还没下载好',
  },
  en: {
    desktopOnly: 'Only the desktop app release build checks for new versions itself',
    manualOnly: "This package can't update itself. Download it from the releases page",
    notReady: "The new version hasn't finished downloading",
  },
})
