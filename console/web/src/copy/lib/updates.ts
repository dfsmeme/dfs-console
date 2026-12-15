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
    denied: (status: string | number | null | undefined) => `拒绝访问（${status}）`,
    rateLimited: (status: string | number | null | undefined) => `被限流（${status}）`,
    notFound: '找不到发布（404）',
    unreachable: (host: string | number | null | undefined, reason: string | number | null | undefined) =>
      `连不上 ${host}（${reason}）`,
    badStatus: (host: string | number | null | undefined, status: string | number | null | undefined) =>
      `${host} 出错（${status}）`,
    badContent: (reason: string | number | null | undefined) => `返回内容不对（${reason}）`,
    blockedUntil: (when: string | number | null | undefined) => `${when} 后再查`,
    failing: '3 天没能检查更新',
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
    denied: (status: string | number | null | undefined) => `Access denied (${status})`,
    rateLimited: (status: string | number | null | undefined) => `Rate limited (${status})`,
    notFound: 'No release found (404)',
    unreachable: (host: string | number | null | undefined, reason: string | number | null | undefined) =>
      `Can't reach ${host} (${reason})`,
    badStatus: (host: string | number | null | undefined, status: string | number | null | undefined) =>
      `${host} error (${status})`,
    badContent: (reason: string | number | null | undefined) => `Unexpected response (${reason})`,
    blockedUntil: (when: string | number | null | undefined) => `Try after ${when}`,
    failing: "Couldn't check for updates for 3 days",
  },
})
