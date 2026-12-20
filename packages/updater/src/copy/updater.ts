import { bilingual } from '@dfs/contracts'

export const updaterCopy = bilingual({
  zh: {
    resumed: (from: string | number | null | undefined, total: string | number | null | undefined) =>
      `接着上次的下载：从 ${from} 起，共 ${total}`,
    badVersion: (a: string | number | null | undefined) => `版本号无效：${a}`,
    failDenied: (host: string | number | null | undefined, status: string | number | null | undefined) =>
      `检查更新失败：${host} 拒绝访问（${status}）`,
    failRateLimited: (host: string | number | null | undefined, status: string | number | null | undefined) =>
      `检查更新失败：${host} 限流（${status}）`,
    failNotFound: (host: string | number | null | undefined) => `检查更新失败：${host} 上未找到发布版本（404）`,
    failUnreachable: (host: string | number | null | undefined, error: string | number | null | undefined) =>
      `检查更新失败：无法连接 ${host}（${error}）`,
    failStatus: (host: string | number | null | undefined, status: string | number | null | undefined) =>
      `检查更新失败：${host} 返回错误（${status}）`,
    failContent: (error: string | number | null | undefined) => `检查更新失败：响应内容无效（${error}）`,
    failSignature: (reason: string | number | null | undefined) => `检查更新失败：签名无效（${reason}）`,
    failExpired: (reason: string | number | null | undefined) =>
      `检查更新失败：清单已过期或本机时间不准确（${reason}）`,
    failRollback: (reason: string | number | null | undefined) => `检查更新失败：版本回退（${reason}）`,
    tooLarge: '清单过大',
    sizeMismatch: (
      name: string | number | null | undefined,
      got: string | number | null | undefined,
      want: string | number | null | undefined,
    ) => `下载的 ${name} 大小不对（${got} 字节，清单写的 ${want}），没有装`,
    noPackage: (version: string | number | null | undefined) =>
      `清单中缺少适用于本机的 ${version} 安装包，需从发布页下载`,
    tooBig: (name: string | number | null | undefined, want: string | number | null | undefined) =>
      `下载的 ${name} 比清单写的 ${want} 字节大，停了，没有装`,
    verifyFailed: '安装包校验未通过，未安装',
    noSpace: (
      assetCount: string | number | null | undefined,
      dir: string | number | null | undefined,
      free: string | number | null | undefined,
    ) => `磁盘空间不足：新版本需要 ${assetCount}，${dir} 所在磁盘剩余 ${free}`,
    downloadUnreachable: (host: string | number | null | undefined, error: string | number | null | undefined) =>
      `下载失败：无法连接 ${host}（${error}）`,
    downloadStatus: (host: string | number | null | undefined, status: string | number | null | undefined) =>
      `下载失败：${host} 返回 ${status}`,
    diskFull: (dir: string | number | null | undefined, received: string | number | null | undefined) =>
      `空间不足：${dir} 所在磁盘已满，下载停在 ${received}`,
    downloadBroke: (received: string | number | null | undefined, error: string | number | null | undefined) =>
      `下载失败：在 ${received} 处中断（${error}）`,
    checksumMismatch: (
      name: string | number | null | undefined,
      value: string | number | null | undefined,
      value2: string | number | null | undefined,
    ) => `下载的 ${name} 和版本清单的 sha256 对不上（下载的 ${value}…，清单写的 ${value2}…），没有装`,
    folderLocked: (dir: string | number | null | undefined) => `程序目录：${dir}`,
  },
  en: {
    resumed: (from: string | number | null | undefined, total: string | number | null | undefined) =>
      `Resuming the earlier download from ${from} of ${total}`,
    badVersion: (a: string | number | null | undefined) => `Invalid version number: ${a}`,
    failDenied: (host: string | number | null | undefined, status: string | number | null | undefined) =>
      `Update check failed: ${host} denied access (${status})`,
    failRateLimited: (host: string | number | null | undefined, status: string | number | null | undefined) =>
      `Update check failed: ${host} rate limited (${status})`,
    failNotFound: (host: string | number | null | undefined) =>
      `Update check failed: no release found on ${host} (404)`,
    failUnreachable: (host: string | number | null | undefined, error: string | number | null | undefined) =>
      `Update check failed: can't connect to ${host} (${error})`,
    failStatus: (host: string | number | null | undefined, status: string | number | null | undefined) =>
      `Update check failed: ${host} error (${status})`,
    failContent: (error: string | number | null | undefined) => `Update check failed: unexpected response (${error})`,
    failSignature: (reason: string | number | null | undefined) => `Update check failed: bad signature (${reason})`,
    failExpired: (reason: string | number | null | undefined) =>
      `Update check failed: manifest expired, or this computer's clock is wrong (${reason})`,
    failRollback: (reason: string | number | null | undefined) => `Update check failed: version rollback (${reason})`,
    tooLarge: 'manifest too large',
    sizeMismatch: (
      name: string | number | null | undefined,
      got: string | number | null | undefined,
      want: string | number | null | undefined,
    ) => `The downloaded ${name} has the wrong size (${got} bytes, manifest says ${want}). Not installed`,
    noPackage: (version: string | number | null | undefined) =>
      `The manifest has no ${version} package for this computer. Download it from the release page`,
    tooBig: (name: string | number | null | undefined, want: string | number | null | undefined) =>
      `The downloaded ${name} is larger than the ${want} bytes in the manifest. Stopped, not installed`,
    verifyFailed: 'The downloaded installer failed verification. Not installed',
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
      `The downloaded ${name} doesn't match the manifest sha256 (downloaded ${value}…, manifest says ${value2}…). Not installed`,
    folderLocked: (dir: string | number | null | undefined) => `App folder: ${dir}`,
  },
})
