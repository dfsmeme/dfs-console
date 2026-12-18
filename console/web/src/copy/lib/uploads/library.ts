import { bilingual } from '@dfs/contracts'

export const libraryUploadCopy = bilingual({
  zh: {
    cardTitle: (name: string | number | null | undefined) => `素材 · ${name}`,
    notInstalled: '没装素材库，传不了文件。桌面程序里拖进来的会放路径',
    notStarted: (reason: string | number | null | undefined) => `素材库没开，传不了文件：${reason}`,
    startTimeout: '素材库启动太久，没传。稍后再试',
    remoteOffline: (machine: string) => `连不上 ${machine}，文件还没传`,
    remoteCardTitle: (name: string, machine: string) => `素材 · ${name}（${machine}）`,
    remoteCardNote: (machine: string) => `在 ${machine} 的素材库里，原件和项目都在那台`,
  },
  en: {
    cardTitle: (name: string | number | null | undefined) => `Asset · ${name}`,
    notInstalled:
      'The asset library isn’t installed, so files can’t be uploaded. In the desktop app, dropped files go in as paths',
    notStarted: (reason: string | number | null | undefined) =>
      `The asset library isn’t running, so nothing was uploaded: ${reason}`,
    startTimeout: 'The asset library took too long to start. Nothing was uploaded. Try again shortly',
    remoteOffline: (machine: string) => `Can’t reach ${machine}; the file hasn’t been sent`,
    remoteCardTitle: (name: string, machine: string) => `Asset · ${name} (${machine})`,
    remoteCardNote: (machine: string) => `In ${machine}’s asset library; the original and the project are both there`,
  },
})
