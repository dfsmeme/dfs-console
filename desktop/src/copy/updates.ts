import { bilingual } from '@dfs/contracts'

export const updatesCopy = bilingual({
  zh: {
    menuFailing: '连续 3 天未能检查更新…',
    retryDownload: '重新下载',
    migrationTag: '（需迁移数据）',
    menuMigration: (version: string | number | null | undefined) => `新版本 ${version} 需迁移数据…`,
    migrationNote: (note: string | number | null | undefined) => `需迁移数据：${note}`,
    noPermission: (target: string | number | null | undefined) =>
      `无权修改 ${target} 中的程序。需从发布页手动下载新版本`,
    noRoom: (target: string | number | null | undefined) => `磁盘空间不足：${target} 所在磁盘无法容纳新版本`,
    swapFailed: (error: string | number | null | undefined) => `安装新版本失败：${error}`,
    downloading: (version: string | number | null | undefined, percent: string | number | null | undefined) =>
      `正在下载新版本 ${version}（${percent}%）…`,
    menuRestart: (version: string | number | null | undefined) => `新版本 ${version}：重启并更新…`,
    menuDownload: (version: string | number | null | undefined) => `新版本 ${version}：前往下载…`,
    menuRetry: (version: string | number | null | undefined) => `新版本 ${version} 下载失败…`,
    noNotes: '这个版本暂无发布说明',
    readyTitle: (version: string | number | null | undefined, current: string | number | null | undefined) =>
      `新版本 v${version} 已下载（当前 v${current}）`,
    restartUpdate: '重启并更新',
    later: '稍后',
    availableTitle: (version: string | number | null | undefined, current: string | number | null | undefined) =>
      `有新版本 v${version}（当前 v${current}）`,
    download: '前往下载',
    previousGone: (path: string | number | null | undefined) => `找不到旧版本：${path}`,
    menuOnQuit: (version: string | number | null | undefined) => `新版本 ${version}：退出时安装…`,
    menuConfirm: (version: string | number | null | undefined) => `新版本 ${version} 待确认安装…`,
    onQuitTitle: (version: string | number | null | undefined, current: string | number | null | undefined) =>
      `新版本 v${version} 已下载，退出时安装（当前 v${current}）`,
    confirmTitle: (version: string | number | null | undefined) => `安装 v${version} 前需确认`,
    reasonIrreversible: '迁移数据后无法回退到旧版本',
    reasonManual: '需手动迁移数据',
    reasonPermission: '需要额外权限',
    reasonFolder: '无法写入程序所在目录',
    backupsAt: (dir: string | number | null | undefined) => `数据库备份：${dir}`,
    recoveryAt: (url: string | number | null | undefined) => `回退方法：${url}`,
    confirmInstall: '确认并安装',
  },
  en: {
    menuFailing: "Couldn't check for updates for 3 days…",
    retryDownload: 'Download again',
    migrationTag: ' (migrates data)',
    menuMigration: (version: string | number | null | undefined) => `New version ${version} migrates data…`,
    migrationNote: (note: string | number | null | undefined) => `Migrates data: ${note}`,
    noPermission: (target: string | number | null | undefined) =>
      `No permission to change the app in ${target}. Download the new version from the release page`,
    noRoom: (target: string | number | null | undefined) =>
      `Not enough space for the new version on the disk containing ${target}`,
    swapFailed: (error: string | number | null | undefined) => `Couldn't install the new version: ${error}`,
    downloading: (version: string | number | null | undefined, percent: string | number | null | undefined) =>
      `Downloading new version ${version} (${percent}%)…`,
    menuRestart: (version: string | number | null | undefined) => `New version ${version}: restart and update…`,
    menuDownload: (version: string | number | null | undefined) => `New version ${version}: download…`,
    menuRetry: (version: string | number | null | undefined) => `Version ${version} download failed…`,
    noNotes: 'This version has no release notes',
    readyTitle: (version: string | number | null | undefined, current: string | number | null | undefined) =>
      `New version v${version} is downloaded (current v${current})`,
    restartUpdate: 'Restart and update',
    later: 'Later',
    availableTitle: (version: string | number | null | undefined, current: string | number | null | undefined) =>
      `New version v${version} is available (current v${current})`,
    download: 'Download',
    previousGone: (path: string | number | null | undefined) => `Previous version not found: ${path}`,
    menuOnQuit: (version: string | number | null | undefined) => `New version ${version}: installs when you quit…`,
    menuConfirm: (version: string | number | null | undefined) => `Confirm installation of ${version}…`,
    onQuitTitle: (version: string | number | null | undefined, current: string | number | null | undefined) =>
      `New version v${version} is downloaded and installs when you quit (current v${current})`,
    confirmTitle: (version: string | number | null | undefined) => `Confirm installation of v${version}`,
    reasonIrreversible: 'After migration, the previous version can no longer be restored',
    reasonManual: 'Manual data migration required',
    reasonPermission: 'Needs extra permissions',
    reasonFolder: "Can't write to the app's folder",
    backupsAt: (dir: string | number | null | undefined) => `Database backups: ${dir}`,
    recoveryAt: (url: string | number | null | undefined) => `Rollback instructions: ${url}`,
    confirmInstall: 'Confirm and install',
  },
})
