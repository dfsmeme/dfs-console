import { bilingual } from '@dfs/contracts'

export const updatesCopy = bilingual({
  zh: {
    checking: '正在检查更新…',
    downloading: (version: string | number | null | undefined, state: string | number | null | undefined) =>
      `正在下载新版本 ${version}（${state}%）`,
    ready: (version: string | number | null | undefined) => `新版本 ${version} 已下载，重启后更新`,
    readyChannel: (version: string | number | null | undefined) => `新版本 ${version} 已下载`,
    failedBefore: (version: string | number | null | undefined) => `此主机安装 ${version} 失败，请等待下一版本`,
    available: (version: string | number | null | undefined) => `有新版本 ${version}`,
    upToDate: '已是最新版本',
    downloadFailed: (version: string | number | null | undefined) => `新版本 ${version} 自动下载失败`,
    checkFailed: '检查更新失败',
    notChecked: '尚未检查更新',
    denied: (status: string | number | null | undefined) => `拒绝访问（${status}）`,
    rateLimited: (status: string | number | null | undefined) => `被限流（${status}）`,
    notFound: '未找到发布版本（404）',
    unreachable: (host: string | number | null | undefined, reason: string | number | null | undefined) =>
      `无法连接 ${host}（${reason}）`,
    badStatus: (host: string | number | null | undefined, status: string | number | null | undefined) =>
      `${host} 出错（${status}）`,
    badContent: (reason: string | number | null | undefined) => `响应内容异常（${reason}）`,
    blockedUntil: (when: string | number | null | undefined) => `${when} 后重试`,
    failing: '已连续 3 天未能检查更新',
    badSignature: '签名验证失败',
    expired: '清单已过期或本机时间有误',
    rollback: '版本回退',
    migration: (version: string | number | null | undefined) => `${version} 需要迁移数据`,
    readyConfirm: (version: string | number | null | undefined) => `新版本 ${version} 已下载，安装前需确认`,
    readyOnQuit: (version: string | number | null | undefined) => `新版本 ${version} 已下载，退出时安装`,
    whyIrreversible: '迁移数据后无法回退到旧版本',
    whyManual: '需要手动迁移数据',
    whyPermission: '需要额外权限',
    whyFolder: '无法写入程序所在目录',
    installed: (from: string | number | null | undefined, to: string | number | null | undefined) =>
      `已从 v${from} 更新到 v${to}`,
    rolledBack: (
      to: string | number | null | undefined,
      from: string | number | null | undefined,
      reason: string | number | null | undefined,
    ) => `v${to} 安装失败，已回退至 v${from}：${reason}`,
    notInstalled: (to: string | number | null | undefined, reason: string | number | null | undefined) =>
      `v${to} 安装失败：${reason}`,
    keptNew: (to: string | number | null | undefined) => `v${to} 启动失败，未恢复旧版本`,
  },
  en: {
    checking: 'Checking for updates…',
    downloading: (version: string | number | null | undefined, state: string | number | null | undefined) =>
      `Downloading version ${version} (${state}%)`,
    ready: (version: string | number | null | undefined) => `Version ${version} is downloaded. Restart to update`,
    readyChannel: (version: string | number | null | undefined) => `Version ${version} is downloaded`,
    failedBefore: (version: string | number | null | undefined) =>
      `Installation of ${version} failed on this host. Wait for the next version`,
    available: (version: string | number | null | undefined) => `Version ${version} is available`,
    upToDate: 'Up to date',
    downloadFailed: (version: string | number | null | undefined) => `Automatic download failed for version ${version}`,
    checkFailed: "Couldn't check for updates",
    notChecked: 'No update checks yet',
    denied: (status: string | number | null | undefined) => `Access denied (${status})`,
    rateLimited: (status: string | number | null | undefined) => `Rate limited (${status})`,
    notFound: 'No release found (404)',
    unreachable: (host: string | number | null | undefined, reason: string | number | null | undefined) =>
      `Can’t connect to ${host} (${reason})`,
    badStatus: (host: string | number | null | undefined, status: string | number | null | undefined) =>
      `${host} error (${status})`,
    badContent: (reason: string | number | null | undefined) => `Unexpected response (${reason})`,
    blockedUntil: (when: string | number | null | undefined) => `Retry after ${when}`,
    failing: 'Update checks have failed for 3 days',
    badSignature: 'Invalid signature',
    expired: 'Manifest expired or system clock incorrect',
    rollback: 'Version rollback',
    migration: (version: string | number | null | undefined) => `Version ${version} requires data migration`,
    readyConfirm: (version: string | number | null | undefined) =>
      `Version ${version} downloaded. Confirm before installing`,
    readyOnQuit: (version: string | number | null | undefined) =>
      `Version ${version} is downloaded and installs on quit`,
    whyIrreversible: 'Can’t revert to an earlier version after data migration',
    whyManual: 'Manual data migration required',
    whyPermission: 'Needs extra permissions',
    whyFolder: "Can't write to the app's folder",
    installed: (from: string | number | null | undefined, to: string | number | null | undefined) =>
      `Updated from v${from} to v${to}`,
    rolledBack: (
      to: string | number | null | undefined,
      from: string | number | null | undefined,
      reason: string | number | null | undefined,
    ) => `Failed to install v${to}. Rolled back to v${from}: ${reason}`,
    notInstalled: (to: string | number | null | undefined, reason: string | number | null | undefined) =>
      `Failed to install v${to}: ${reason}`,
    keptNew: (to: string | number | null | undefined) =>
      `v${to} failed to start. The previous version was not restored`,
  },
})
