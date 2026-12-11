import { bilingual } from '@dfs/contracts'

export const libraryUploadCopy = bilingual({
  zh: {
    cardTitle: (name: string | number | null | undefined) => `素材 · ${name}`,
    notInstalled: '没装素材库，传不了文件。桌面程序里拖进来的会放路径',
    notStarted: (reason: string | number | null | undefined) => `素材库没开，传不了文件：${reason}`,
    startTimeout: '素材库启动太久，没传。稍后再试',
    offline: '网断了，没传完',
    serverStatus: (status: string | number | null | undefined) => `素材库回了 ${status}，没传完`,
    moving: '存储目录正在搬，搬完再传',
    readFailed: '读不了这个文件',
  },
  en: {
    cardTitle: (name: string | number | null | undefined) => `Asset · ${name}`,
    notInstalled:
      'The asset library isn’t installed, so files can’t be uploaded. In the desktop app, dropped files go in as paths',
    notStarted: (reason: string | number | null | undefined) =>
      `The asset library isn’t running, so nothing was uploaded: ${reason}`,
    startTimeout: 'The asset library took too long to start. Nothing was uploaded. Try again shortly',
    offline: 'The connection dropped before the upload finished',
    serverStatus: (status: string | number | null | undefined) =>
      `The asset library answered ${status}. The upload didn’t finish`,
    moving: 'The storage folder is moving. Upload after it finishes',
    readFailed: 'Couldn’t read this file',
  },
})
