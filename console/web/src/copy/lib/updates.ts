import { bilingual } from '@dfs/contracts'

export const updatesCopy = bilingual({
  zh: {
    checking: '正在检查更新…',
    downloading: (version: string | number | null | undefined, state: string | number | null | undefined) =>
      `正在下载新版本 ${version}（${state}%）`,
    ready: (version: string | number | null | undefined) => `新版本 ${version} 已下载，重启后更新`,
    readyChannel: (version: string | number | null | undefined) => `新版本 ${version} 已下载`,
    failedBefore: (version: string | number | null | undefined) => `${version} 在这台主机上没换上，等下一版`,
    available: (version: string | number | null | undefined) => `有新版本 ${version}`,
    upToDate: '已是最新版本',
    downloadFailed: (version: string | number | null | undefined) => `有新版本 ${version}，没能自动下载`,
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
    badSignature: '签名不对',
    expired: '清单过期（或本机时间不对）',
    rollback: '版本回退',
    migration: (version: string | number | null | undefined) => `${version} 要迁移数据`,
    readyConfirm: (version: string | number | null | undefined) => `新版本 ${version} 已下载，要你确认后再装`,
    readyOnQuit: (version: string | number | null | undefined) => `新版本 ${version} 已下载，退出时安装`,
    whyIrreversible: '迁移数据后不能退回旧版本',
    whyManual: '要手动迁移数据',
    whyPermission: '要额外权限',
    whyFolder: '程序所在的目录写不进去',
    installed: (from: string | number | null | undefined, to: string | number | null | undefined) =>
      `已从 v${from} 更新到 v${to}`,
    rolledBack: (
      to: string | number | null | undefined,
      from: string | number | null | undefined,
      reason: string | number | null | undefined,
    ) => `v${to} 没装上，已回到 v${from}：${reason}`,
    notInstalled: (to: string | number | null | undefined, reason: string | number | null | undefined) =>
      `v${to} 没装上：${reason}`,
    keptNew: (to: string | number | null | undefined) => `v${to} 启动失败，没有换回旧程序`,
  },
  en: {
    checking: 'Checking for updates…',
    downloading: (version: string | number | null | undefined, state: string | number | null | undefined) =>
      `Downloading version ${version} (${state}%)`,
    ready: (version: string | number | null | undefined) => `Version ${version} is downloaded. Restart to update`,
    readyChannel: (version: string | number | null | undefined) => `Version ${version} is downloaded`,
    failedBefore: (version: string | number | null | undefined) =>
      `${version} didn't work on this host. Wait for the next version`,
    available: (version: string | number | null | undefined) => `Version ${version} is available`,
    upToDate: 'Up to date',
    downloadFailed: (version: string | number | null | undefined) =>
      `Version ${version} is out, but couldn't download automatically`,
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
    badSignature: 'Bad signature',
    expired: "Manifest expired (or this computer's clock is wrong)",
    rollback: 'Version rollback',
    migration: (version: string | number | null | undefined) => `${version} migrates data`,
    readyConfirm: (version: string | number | null | undefined) => `Version ${version} is downloaded and needs your OK`,
    readyOnQuit: (version: string | number | null | undefined) =>
      `Version ${version} is downloaded and installs on quit`,
    whyIrreversible: "The data migration can't be undone",
    whyManual: 'Data must be migrated by hand',
    whyPermission: 'Needs extra permissions',
    whyFolder: "Can't write to the app's folder",
    installed: (from: string | number | null | undefined, to: string | number | null | undefined) =>
      `Updated from v${from} to v${to}`,
    rolledBack: (
      to: string | number | null | undefined,
      from: string | number | null | undefined,
      reason: string | number | null | undefined,
    ) => `v${to} didn't work, back on v${from}: ${reason}`,
    notInstalled: (to: string | number | null | undefined, reason: string | number | null | undefined) =>
      `v${to} wasn't installed: ${reason}`,
    keptNew: (to: string | number | null | undefined) => `v${to} failed to start; the previous version wasn't restored`,
  },
})
