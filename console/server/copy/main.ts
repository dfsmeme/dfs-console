import { bilingual } from '@dfs/contracts'

export const mainCopy = bilingual({
  zh: {
    guardProblem: (file: string) =>
      `无法核实独占锁文件 ${file}，文件可能无效、格式不支持或缺少配套文件。请停止使用这份数据的程序和自启服务，保留原文件，备份整个数据目录，核对安装和文件来源后再恢复。`,
    unverifiedDatabase: (path: string) =>
      `无法确认 ${path} 属于这份数据，未打开库。请先停止所有使用这份数据的程序和自启服务，备份数据，再选择包含完整数据库和边文件的原目录。不要单独链接这些文件。`,
    migrationConflict: (src: string, dest: string) =>
      `无法安全迁移数据。请停止使用这两份数据的程序和自启服务，备份并核对目录 ${src} 和 ${dest}，再明确选择要打开的目录。`,
    lockFailure: (file: string, reason: string) =>
      `无法在 ${file} 取得独占锁（${reason}）。请检查数据目录权限和可用空间，使用支持目录创建、重命名和 SQLite 文件锁的本机磁盘。`,
    interruptedLock: (file: string) =>
      `上次启动异常中断，${file} 留有记录。请用同版本或更新的程序启动，程序会先核对独占锁。`,
    uncertainLock: (file: string) =>
      `无法确认数据目录锁的归属，未启动工作台。请先停止所有使用这份数据的程序和自启服务，确认没有其他实例正在启动，再将 ${file} 移到别处后重试。`,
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
    stepSeparator: '；',
    pluginSeparator: '、',
    none: '没有',
  },
  en: {
    guardProblem: (file: string) =>
      `Cannot verify the exclusive lock file ${file}. It may be invalid, use an unsupported format or be missing related files. Stop apps and login services using the data. Keep the original files, back up the entire data folder and verify the installation and files before recovery.`,
    unverifiedDatabase: (path: string) =>
      `Could not verify that ${path} belongs to this data folder. The database was left closed. Stop all apps and login services using the data, back it up, and select the original folder containing the database and its side files. Keep these files together without individual links.`,
    migrationConflict: (src: string, dest: string) =>
      `Data migration could not proceed safely. Stop apps and login services using these folders, back up and check ${src} and ${dest}, then explicitly select the folder to open.`,
    lockFailure: (file: string, reason: string) =>
      `Cannot obtain an exclusive lock at ${file} (${reason}). Check folder permissions and disk space. Use a local drive supporting directories, renames and SQLite file locking.`,
    interruptedLock: (file: string) =>
      `An interrupted run left a record at ${file}. Start this version or a newer one to check the exclusive lock and recover.`,
    uncertainLock: (file: string) =>
      `The console could not verify the data folder lock and did not start. Stop all apps and login services using this data and check that no instance is starting. Then move ${file} aside and try again.`,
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
    stepSeparator: '; ',
    pluginSeparator: ', ',
    none: 'none',
  },
})
