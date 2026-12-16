import { bilingual } from '@dfs/contracts'

export const mainCopy = bilingual({
  zh: {
    moved: (moved: string | number | null | undefined) => `挪到新目录：${moved}`,
    created: (to: string | number | null | undefined) => `新建了库（第 ${to} 版）`,
    migrated: (
      from: string | number | null | undefined,
      to: string | number | null | undefined,
      value: string | number | null | undefined,
      backup: string | number | null | undefined,
    ) => `库从第 ${from} 版迁到第 ${to} 版：${value}。迁移前的备份：${backup}`,
    projectsDir: (preparedProjectsDir: string | number | null | undefined) =>
      `新建了放工程的目录：${preparedProjectsDir}`,
    storageMove: (note: string | number | null | undefined) => `上次换存储目录没做完：${note}`,
    noRelease: (distDir: string | number | null | undefined) =>
      `发布版的界面不在 ${distDir}：在 console 目录运行 pnpm build:release`,
    pluginName: (name: string | number | null | undefined, id: string | number | null | undefined) =>
      `${name}（${id}）`,
    console: (localOrigin: string | number | null | undefined) => `工作台：${localOrigin}`,
    dataDir: (dataDir: string | number | null | undefined) => `数据目录：${dataDir}`,
    newProjects: (value: string | number | null | undefined) => `新建的工程放在：${value}`,
    storage: (value: string | number | null | undefined) => `存储目录：${value}`,
    plugins: (value: string | number | null | undefined) => `插件：${value}`,
    badManifest: (file: string | number | null | undefined, message: string | number | null | undefined) =>
      `插件清单 ${file} 有问题：${message}`,
    pairHint: '\n配对链接 10 分钟内有效，只能用一次；要新链接时在 console 目录执行 pnpm pair。\n',
    pairNotPrinted: '配对链接没打印出来：',
    residentPairHint: '要配对新设备时，在这台主机上运行 dfs-console pair。',
    pairHeader: '新的配对链接，10 分钟内有效，只能用一次：',
    controlFailed: '本机管理通道没开起来，dfs-console pair 用不了：',
    portInUse: (port: string | number | null | undefined) => `端口 ${port} 已被占用，用 PORT 换一个`,
    desktopGone: '桌面程序断开了，工作台服务跟着退出',
    stepSeparator: '；',
    pluginSeparator: '、',
    none: '没有',
  },
  en: {
    moved: (moved: string | number | null | undefined) => `Moved to a new folder: ${moved}`,
    created: (to: string | number | null | undefined) => `Created the database (version ${to})`,
    migrated: (
      from: string | number | null | undefined,
      to: string | number | null | undefined,
      value: string | number | null | undefined,
      backup: string | number | null | undefined,
    ) => `Migrated the database from version ${from} to ${to}: ${value}. Backup before migrating: ${backup}`,
    projectsDir: (preparedProjectsDir: string | number | null | undefined) =>
      `Created the projects folder: ${preparedProjectsDir}`,
    storageMove: (note: string | number | null | undefined) => `The last storage folder move didn't finish: ${note}`,
    noRelease: (distDir: string | number | null | undefined) =>
      `The release build UI is not in ${distDir}. Run pnpm build:release in the console folder`,
    pluginName: (name: string | number | null | undefined, id: string | number | null | undefined) => `${name} (${id})`,
    console: (localOrigin: string | number | null | undefined) => `Console: ${localOrigin}`,
    dataDir: (dataDir: string | number | null | undefined) => `Data folder: ${dataDir}`,
    newProjects: (value: string | number | null | undefined) => `New projects go in: ${value}`,
    storage: (value: string | number | null | undefined) => `Storage folder: ${value}`,
    plugins: (value: string | number | null | undefined) => `Plugins: ${value}`,
    badManifest: (file: string | number | null | undefined, message: string | number | null | undefined) =>
      `Plugin manifest ${file} has a problem: ${message}`,
    pairHint:
      '\nPairing links are valid for 10 minutes and can be used once. For a new link, run pnpm pair in the console folder.\n',
    pairNotPrinted: "The pairing link wasn't printed:",
    residentPairHint: 'To pair a new device, run dfs-console pair on this host.',
    pairHeader: 'New pairing link, valid for 10 minutes and usable once:',
    controlFailed: "The local control channel didn't start, so dfs-console pair won't work:",
    portInUse: (port: string | number | null | undefined) => `Port ${port} is in use. Choose another with PORT`,
    desktopGone: 'The desktop app disconnected, so the console service is quitting',
    stepSeparator: '; ',
    pluginSeparator: ', ',
    none: 'none',
  },
})
