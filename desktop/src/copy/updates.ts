import { bilingual } from '@dfs/contracts'

export const updatesCopy = bilingual({
  zh: {
    badVersion: (a: string | number | null | undefined) => `版本号无效：${a}`,
    notRelease: '没有版本号',
    cantReach: (
      what: string | number | null | undefined,
      host: string | number | null | undefined,
      error: string | number | null | undefined,
    ) => `${what}失败：无法连接 ${host}（${error}）`,
    failDenied: (host: string | number | null | undefined, status: string | number | null | undefined) =>
      `查新版本失败：${host} 拒绝访问（${status}）`,
    failRateLimited: (host: string | number | null | undefined, status: string | number | null | undefined) =>
      `查新版本失败：${host} 限流（${status}）`,
    failNotFound: (host: string | number | null | undefined) => `查新版本失败：${host} 上找不到发布（404）`,
    failUnreachable: (host: string | number | null | undefined, error: string | number | null | undefined) =>
      `查新版本失败：连不上 ${host}（${error}）`,
    failStatus: (host: string | number | null | undefined, status: string | number | null | undefined) =>
      `查新版本失败：${host} 出错（${status}）`,
    failContent: (error: string | number | null | undefined) => `查新版本失败：返回内容不对（${error}）`,
    menuFailing: '3 天没能检查更新…',
    badStatus: (
      what: string | number | null | undefined,
      host: string | number | null | undefined,
      status: string | number | null | undefined,
    ) => `${what}失败：${host} 返回 ${status}`,
    checking: '查新版本',
    notJson: '不是 JSON',
    noChecksumFile: (CHECKSUM_FILE: string | number | null | undefined) =>
      `发布页没有校验和文件 ${CHECKSUM_FILE}，没有下载`,
    checksumDownload: '下载校验和',
    noChecksum: (name: string | number | null | undefined) => `发布页的校验和里没有 ${name}，没有下载`,
    noSpace: (
      assetCount: string | number | null | undefined,
      dir: string | number | null | undefined,
      free: string | number | null | undefined,
    ) => `空间不够：新版本要 ${assetCount}，${dir} 所在的盘只剩 ${free}`,
    downloadUnreachable: (host: string | number | null | undefined, error: string | number | null | undefined) =>
      `下载失败：无法连接 ${host}（${error}）`,
    downloadStatus: (host: string | number | null | undefined, status: string | number | null | undefined) =>
      `下载失败：${host} 返回 ${status}`,
    diskFull: (dir: string | number | null | undefined, received: string | number | null | undefined) =>
      `空间不足：${dir} 所在磁盘已满，下载停在 ${received}`,
    downloadBroke: (received: string | number | null | undefined, error: string | number | null | undefined) =>
      `下载失败：到 ${received} 时中断（${error}）`,
    checksumMismatch: (
      name: string | number | null | undefined,
      value: string | number | null | undefined,
      value2: string | number | null | undefined,
    ) => `下载的 ${name} 和发布页的校验和对不上（下载的 ${value}…，发布页写的 ${value2}…），没有装`,
    noPermission: (target: string | number | null | undefined) =>
      `没有权限改 ${target} 里的程序：去发布页手动下载新版本`,
    noRoom: (target: string | number | null | undefined) => `空间不够：${target} 所在的盘放不下新版本`,
    swapFailed: (error: string | number | null | undefined) => `换新版本失败：${error}`,
    noAppImage: (version: string | number | null | undefined) =>
      `新版本 ${version} 无适配本机的 AppImage，去发布页查看`,
    noWindowsInstaller: (version: string | number | null | undefined) =>
      `新版本 ${version} 无适配本机的 Windows 安装包，去发布页查看`,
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
  },
  en: {
    badVersion: (a: string | number | null | undefined) => `Invalid version number: ${a}`,
    notRelease: 'no version number',
    cantReach: (
      what: string | number | null | undefined,
      host: string | number | null | undefined,
      error: string | number | null | undefined,
    ) => `${what} failed: can't connect to ${host} (${error})`,
    failDenied: (host: string | number | null | undefined, status: string | number | null | undefined) =>
      `Update check failed: ${host} denied access (${status})`,
    failRateLimited: (host: string | number | null | undefined, status: string | number | null | undefined) =>
      `Update check failed: ${host} rate limited (${status})`,
    failNotFound: (host: string | number | null | undefined) =>
      `Update check failed: no release found on ${host} (404)`,
    failUnreachable: (host: string | number | null | undefined, error: string | number | null | undefined) =>
      `Update check failed: can't reach ${host} (${error})`,
    failStatus: (host: string | number | null | undefined, status: string | number | null | undefined) =>
      `Update check failed: ${host} error (${status})`,
    failContent: (error: string | number | null | undefined) => `Update check failed: unexpected response (${error})`,
    menuFailing: "Couldn't check for updates for 3 days…",
    badStatus: (
      what: string | number | null | undefined,
      host: string | number | null | undefined,
      status: string | number | null | undefined,
    ) => `${what} failed: ${host} returned ${status}`,
    checking: 'Checking for updates',
    notJson: 'not JSON',
    noChecksumFile: (CHECKSUM_FILE: string | number | null | undefined) =>
      `The release has no checksum file ${CHECKSUM_FILE}. Not downloaded`,
    checksumDownload: 'Downloading checksums',
    noChecksum: (name: string | number | null | undefined) =>
      `The release checksums don't list ${name}. Not downloaded`,
    noSpace: (
      assetCount: string | number | null | undefined,
      dir: string | number | null | undefined,
      free: string | number | null | undefined,
    ) => `Not enough space: the new version needs ${assetCount}, the disk holding ${dir} has ${free} left`,
    downloadUnreachable: (host: string | number | null | undefined, error: string | number | null | undefined) =>
      `Download failed: can't connect to ${host} (${error})`,
    downloadStatus: (host: string | number | null | undefined, status: string | number | null | undefined) =>
      `Download failed: ${host} returned ${status}`,
    diskFull: (dir: string | number | null | undefined, received: string | number | null | undefined) =>
      `Not enough space: the disk holding ${dir} is full. Download stopped at ${received}`,
    downloadBroke: (received: string | number | null | undefined, error: string | number | null | undefined) =>
      `Download failed: interrupted at ${received} (${error})`,
    checksumMismatch: (
      name: string | number | null | undefined,
      value: string | number | null | undefined,
      value2: string | number | null | undefined,
    ) =>
      `The downloaded ${name} doesn't match the release checksum (downloaded ${value}…, release says ${value2}…). Not installed`,
    noPermission: (target: string | number | null | undefined) =>
      `No permission to change the app in ${target}. Download the new version from the release page`,
    noRoom: (target: string | number | null | undefined) =>
      `Not enough space: the disk holding ${target} can't fit the new version`,
    swapFailed: (error: string | number | null | undefined) => `Couldn't install the new version: ${error}`,
    noAppImage: (version: string | number | null | undefined) =>
      `New version ${version} has no AppImage for this computer. Check the release page`,
    noWindowsInstaller: (version: string | number | null | undefined) =>
      `New version ${version} has no Windows installer for this computer. Check the release page`,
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
  },
})
