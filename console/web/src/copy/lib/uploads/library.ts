import { bilingual } from '@dfs/contracts'

export const libraryUploadCopy = bilingual({
  zh: {
    cardTitle: (name: string | number | null | undefined) => `素材 · ${name}`,
    notInstalled: '没装素材库，传不了文件。桌面程序里拖进来的会放路径',
    notStarted: (reason: string | number | null | undefined) => `素材库没开，传不了文件：${reason}`,
    startTimeout: '素材库启动太久，没传。稍后再试',
  },
  en: {
    cardTitle: (name: string | number | null | undefined) => `Asset · ${name}`,
    notInstalled:
      'The asset library isn’t installed, so files can’t be uploaded. In the desktop app, dropped files go in as paths',
    notStarted: (reason: string | number | null | undefined) =>
      `The asset library isn’t running, so nothing was uploaded: ${reason}`,
    startTimeout: 'The asset library took too long to start. Nothing was uploaded. Try again shortly',
  },
})
