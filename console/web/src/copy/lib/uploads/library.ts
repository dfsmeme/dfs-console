import { bilingual } from '@dfs/contracts'

export const libraryUploadCopy = bilingual({
  zh: {
    cardTitle: (name: string | number | null | undefined) => `素材 · ${name}`,
    notInstalled: '素材库未安装或不可用，无法上传文件。主机桌面窗口拖入的文件将以路径插入',
    notStarted: (reason: string | number | null | undefined) =>
      reason ? `素材库启动失败，无法上传文件：${reason}` : '素材库启动失败，无法上传文件',
    startTimeout: '素材库启动超时，文件未上传，请稍后重试',
    remoteOffline: (machine: string) => `无法连接 ${machine}，上传未完成`,
    remoteCardTitle: (name: string, machine: string) => `素材 · ${name}（${machine}）`,
    remoteCardNote: (machine: string) => `在 ${machine} 的素材库里，原件和项目都在那台`,
  },
  en: {
    cardTitle: (name: string | number | null | undefined) => `Asset · ${name}`,
    notInstalled:
      'Can’t upload files without an available asset library. Files dropped in the host desktop window are added as paths',
    notStarted: (reason: string | number | null | undefined) =>
      reason
        ? `Couldn’t start the asset library. Upload unavailable: ${reason}`
        : 'Couldn’t start the asset library. Upload unavailable',
    startTimeout: 'Asset library startup timed out. Files were not uploaded. Try again later',
    remoteOffline: (machine: string) => `Can’t connect to ${machine}. Upload incomplete`,
    remoteCardTitle: (name: string, machine: string) => `Asset · ${name} (${machine})`,
    remoteCardNote: (machine: string) => `In ${machine}’s asset library; the original and the project are both there`,
  },
})
