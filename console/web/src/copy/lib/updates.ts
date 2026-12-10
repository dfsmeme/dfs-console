import { bilingual } from '@dfs/contracts'

export const updatesCopy = bilingual({
  zh: {
    checking: '正在查新版本…',
    downloading: (version: string | number | null | undefined, state: string | number | null | undefined) =>
      `正在下载新版本 ${version}（${state}%）`,
    ready: (version: string | number | null | undefined) => `新版本 ${version} 已经下载好，重启就换上`,
    available: (version: string | number | null | undefined) => `有新版本 ${version}`,
    upToDate: '已经是最新版本',
    downloadFailed: (version: string | number | null | undefined) => `新版本 ${version} 没下载好`,
    checkFailed: '没查到新版本',
    notChecked: '还没查过新版本',
  },
  en: {
    checking: 'Checking for updates…',
    downloading: (version: string | number | null | undefined, state: string | number | null | undefined) =>
      `Downloading version ${version} (${state}%)`,
    ready: (version: string | number | null | undefined) => `Version ${version} is downloaded. Restart to update`,
    available: (version: string | number | null | undefined) => `Version ${version} is available`,
    upToDate: "You're up to date",
    downloadFailed: (version: string | number | null | undefined) => `Version ${version} didn't finish downloading`,
    checkFailed: "Couldn't find a new version",
    notChecked: "Haven't checked for updates yet",
  },
})
