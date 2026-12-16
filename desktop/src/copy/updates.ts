import { bilingual } from '@dfs/contracts'

export const updatesCopy = bilingual({
  zh: {
    menuFailing: '3 天没能检查更新…',
    retryDownload: '重新下载',
    migrationTag: '（要迁移数据）',
    menuMigration: (version: string | number | null | undefined) => `新版本 ${version} 要迁移数据…`,
    migrationNote: (note: string | number | null | undefined) => `要迁移数据：${note}`,
    noPermission: (target: string | number | null | undefined) =>
      `没有权限改 ${target} 里的程序：去发布页手动下载新版本`,
    noRoom: (target: string | number | null | undefined) => `空间不够：${target} 所在的盘放不下新版本`,
    swapFailed: (error: string | number | null | undefined) => `换新版本失败：${error}`,
    downloading: (version: string | number | null | undefined, percent: string | number | null | undefined) =>
      `正在下载新版本 ${version}（${percent}%）`,
    menuRestart: (version: string | number | null | undefined) => `新版本 ${version}：重启并更新…`,
    menuDownload: (version: string | number | null | undefined) => `新版本 ${version}：去下载…`,
    menuRetry: (version: string | number | null | undefined) => `新版本 ${version} 下载失败…`,
    noNotes: '这个版本暂无发布说明',
    readyTitle: (version: string | number | null | undefined, current: string | number | null | undefined) =>
      `新版本 v${version} 已下载（当前 v${current}）`,
    restartUpdate: '重启并更新',
    later: '以后再说',
    availableTitle: (version: string | number | null | undefined, current: string | number | null | undefined) =>
      `有新版本 v${version}（当前 v${current}）`,
    download: '去下载',
    previousGone: (path: string | number | null | undefined) => `旧程序不在了：${path}`,
    menuOnQuit: (version: string | number | null | undefined) => `新版本 ${version}：退出时安装…`,
    menuConfirm: (version: string | number | null | undefined) => `新版本 ${version} 要你确认…`,
    onQuitTitle: (version: string | number | null | undefined, current: string | number | null | undefined) =>
      `新版本 v${version} 已下载，退出时安装（当前 v${current}）`,
    confirmTitle: (version: string | number | null | undefined) => `v${version} 要你确认后再装`,
    reasonIrreversible: '迁移数据后不能退回旧版本',
    reasonManual: '要手动迁移数据',
    reasonPermission: '要额外权限',
    reasonFolder: '程序所在的目录写不进去',
    backupsAt: (dir: string | number | null | undefined) => `库的备份：${dir}`,
    recoveryAt: (url: string | number | null | undefined) => `怎么退回：${url}`,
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
      `Not enough space: the disk holding ${target} can't fit the new version`,
    swapFailed: (error: string | number | null | undefined) => `Couldn't install the new version: ${error}`,
    downloading: (version: string | number | null | undefined, percent: string | number | null | undefined) =>
      `Downloading new version ${version} (${percent}%)`,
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
    previousGone: (path: string | number | null | undefined) => `The previous version is gone: ${path}`,
    menuOnQuit: (version: string | number | null | undefined) => `New version ${version}: installs when you quit…`,
    menuConfirm: (version: string | number | null | undefined) => `New version ${version} needs your OK…`,
    onQuitTitle: (version: string | number | null | undefined, current: string | number | null | undefined) =>
      `New version v${version} is downloaded and installs when you quit (current v${current})`,
    confirmTitle: (version: string | number | null | undefined) => `v${version} needs your OK before it installs`,
    reasonIrreversible: "The data migration can't be undone",
    reasonManual: 'Data must be migrated by hand',
    reasonPermission: 'Needs extra permissions',
    reasonFolder: "Can't write to the app's folder",
    backupsAt: (dir: string | number | null | undefined) => `Database backups: ${dir}`,
    recoveryAt: (url: string | number | null | undefined) => `How to go back: ${url}`,
    confirmInstall: 'Confirm and install',
  },
})
