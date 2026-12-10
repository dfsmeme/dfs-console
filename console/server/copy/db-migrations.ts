import { bilingual } from '@dfs/contracts'

export const dbMigrationsCopy = bilingual({
  zh: {
    newer: (dbVersion: string | number | null | undefined, appVersion: string | number | null | undefined) =>
      `库是新版本的工作台建的（库是第 ${dbVersion} 版，这个程序只认到第 ${appVersion} 版）。装回新版本再打开；为了不弄坏数据，这个程序没有打开会话，也没有改库。`,
    unreadable: (file: string | number | null | undefined, error: string | number | null | undefined) =>
      `读不了库 ${file}：${error}。库没有改动。`,
    noSpace: '磁盘空间不够',
    backupFailed: (reason: string | number | null | undefined, backupDir: string | number | null | undefined) =>
      `升级前备份库失败（${reason}），没有迁移，库没有改动。腾出空间或检查 ${backupDir} 能不能写，再打开。`,
    step: (
      value: string | number | null | undefined,
      pendingCount: string | number | null | undefined,
      name: string | number | null | undefined,
      value2: string | number | null | undefined,
      version: string | number | null | undefined,
    ) => `第 ${value}/${pendingCount} 步"${name}"（库从第 ${value2} 版到第 ${version} 版）`,
    migrateFailed: (step: string | number | null | undefined, error: string | number | null | undefined) =>
      `升级后迁移库失败：${step}出错：${error}。`,
    restored: (backup: string | number | null | undefined) =>
      `已经退回升级前的库，数据还是旧版本的样子；备份在 ${backup}。`,
    restoreFailed: (
      restoreError: string | number | null | undefined,
      backup: string | number | null | undefined,
      file: string | number | null | undefined,
    ) =>
      `退回备份也失败了（${restoreError}）：先别打开工作台，手动把 ${backup} 拷回 ${file}，删掉同目录的 -wal、-shm 文件。`,
    fallback: '装回旧版本能照常用；或等修好的新版本。',
  },
  en: {
    newer: (dbVersion: string | number | null | undefined, appVersion: string | number | null | undefined) =>
      `The database was created by a newer console (database version ${dbVersion}, this app supports up to ${appVersion}). Install the newer version and open it again. To keep the data safe, this app didn't open a session or change the database.`,
    unreadable: (file: string | number | null | undefined, error: string | number | null | undefined) =>
      `Can't read database ${file}: ${error}. The database was not changed.`,
    noSpace: 'Not enough disk space',
    backupFailed: (reason: string | number | null | undefined, backupDir: string | number | null | undefined) =>
      `Backing up the database before the upgrade failed (${reason}), so nothing was migrated and the database was not changed. Free up space or check that ${backupDir} is writable, then open it again.`,
    step: (
      value: string | number | null | undefined,
      pendingCount: string | number | null | undefined,
      name: string | number | null | undefined,
      value2: string | number | null | undefined,
      version: string | number | null | undefined,
    ) => `step ${value}/${pendingCount} "${name}" (database version ${value2} to ${version})`,
    migrateFailed: (step: string | number | null | undefined, error: string | number | null | undefined) =>
      `Migrating the database after the upgrade failed: ${step} failed: ${error}.`,
    restored: (backup: string | number | null | undefined) =>
      `The database was restored to before the upgrade, so the data is as it was; the backup is at ${backup}.`,
    restoreFailed: (
      restoreError: string | number | null | undefined,
      backup: string | number | null | undefined,
      file: string | number | null | undefined,
    ) =>
      `Restoring the backup also failed (${restoreError}). Don't open the console yet. Copy ${backup} back to ${file} by hand and delete the -wal and -shm files in the same folder.`,
    fallback: 'The previous version works as before, or wait for a fixed new version.',
  },
})
