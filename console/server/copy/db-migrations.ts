import { bilingual } from '@dfs/contracts'

export const dbMigrationsCopy = bilingual({
  zh: {
    newer: (dbVersion: string | number | null | undefined, appVersion: string | number | null | undefined) =>
      `数据库由新版工作台创建（库版本 ${dbVersion}，当前只支持到第 ${appVersion} 版）。装回新版本再打开；当前未打开会话，也未改库`,
    unreadable: (file: string | number | null | undefined, error: string | number | null | undefined) =>
      `无法读取库 ${file}：${error}，库未改动`,
    noSpace: '磁盘空间不够',
    backupFailed: (reason: string | number | null | undefined, backupDir: string | number | null | undefined) =>
      `升级前备份库失败（${reason}），未迁移，库未改动。腾出空间或检查 ${backupDir} 写权限后再打开`,
    step: (
      value: string | number | null | undefined,
      pendingCount: string | number | null | undefined,
      name: string | number | null | undefined,
      value2: string | number | null | undefined,
      version: string | number | null | undefined,
    ) => `第 ${value}/${pendingCount} 步"${name}"（库从第 ${value2} 版到第 ${version} 版）`,
    migrateFailed: (step: string | number | null | undefined, error: string | number | null | undefined) =>
      `升级后迁移库失败：${step}失败：${error}`,
    restored: (backup: string | number | null | undefined) => `已回退到升级前的库，数据保持旧版；备份在 ${backup}`,
    restoreFailed: (
      restoreError: string | number | null | undefined,
      backup: string | number | null | undefined,
      file: string | number | null | undefined,
    ) => `回退备份失败（${restoreError}）：暂勿打开工作台，手动将 ${backup} 复制回 ${file}，删除同目录 -wal、-shm 文件`,
    fallback: '装回旧版本可照常用，或等修复后的新版本',
  },
  en: {
    newer: (dbVersion: string | number | null | undefined, appVersion: string | number | null | undefined) =>
      `The database was created by a newer console (database version ${dbVersion}, this app supports up to ${appVersion}). Install the newer version and open it again. No session was opened and the database wasn't changed`,
    unreadable: (file: string | number | null | undefined, error: string | number | null | undefined) =>
      `Can't read database ${file}: ${error}. The database was not changed`,
    noSpace: 'Not enough disk space',
    backupFailed: (reason: string | number | null | undefined, backupDir: string | number | null | undefined) =>
      `Backing up the database before the upgrade failed (${reason}), so nothing was migrated and the database was not changed. Free up space or check that ${backupDir} is writable, then open it again`,
    step: (
      value: string | number | null | undefined,
      pendingCount: string | number | null | undefined,
      name: string | number | null | undefined,
      value2: string | number | null | undefined,
      version: string | number | null | undefined,
    ) => `step ${value}/${pendingCount} "${name}" (database version ${value2} to ${version})`,
    migrateFailed: (step: string | number | null | undefined, error: string | number | null | undefined) =>
      `Migrating the database after the upgrade failed: ${step} failed: ${error}`,
    restored: (backup: string | number | null | undefined) =>
      `The database was restored to before the upgrade, so the data is as it was; the backup is at ${backup}`,
    restoreFailed: (
      restoreError: string | number | null | undefined,
      backup: string | number | null | undefined,
      file: string | number | null | undefined,
    ) =>
      `Restoring the backup also failed (${restoreError}). Don't open the console yet. Copy ${backup} back to ${file} manually and delete the -wal and -shm files in the same folder`,
    fallback: 'The previous version works as before, or wait for a fixed new version',
  },
})
