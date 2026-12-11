import { bilingual } from '@dfs/contracts'

export const updatesCopy = bilingual({
  zh: {
    checking: '正在检查更新…',
    downloading: (version: string | number | null | undefined, state: string | number | null | undefined) =>
      `正在下载新版本 ${version}（${state}%）`,
    ready: (version: string | number | null | undefined) => `新版本 ${version} 已下载，重启后更新`,
    available: (version: string | number | null | undefined) => `有新版本 ${version}`,
    upToDate: '已是最新版本',
    downloadFailed: (version: string | number | null | undefined) => `新版本 ${version} 下载失败`,
    checkFailed: '检查更新失败',
    notChecked: '尚未检查更新',
  },
  en: {
    checking: 'Checking for updates…',
    downloading: (version: string | number | null | undefined, state: string | number | null | undefined) =>
      `Downloading version ${version} (${state}%)`,
    ready: (version: string | number | null | undefined) => `Version ${version} is downloaded. Restart to update`,
    available: (version: string | number | null | undefined) => `Version ${version} is available`,
    upToDate: 'Up to date',
    downloadFailed: (version: string | number | null | undefined) => `Version ${version} download failed`,
    checkFailed: "Couldn't check for updates",
    notChecked: "Haven't checked for updates yet",
  },
})
