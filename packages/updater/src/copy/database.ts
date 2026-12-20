import { bilingual } from '@dfs/contracts'

export const databaseCopy = bilingual({
  zh: {
    invalid: (file: string) => `无法确认数据库的结构或完整性，请保留现场并检查文件和权限（${file}）`,
    missing: (file: string) => `找不到原有数据库，请核对数据目录（${file}）`,
    newer: (file: string, actual: number, target: number) =>
      `${file} 是第 ${actual} 版，当前程序只支持到第 ${target} 版。需重新安装新版`,
    space: (dir: string) => `磁盘空间不足，释放空间后重试（${dir}）`,
    recovery: (dir: string) =>
      `请停止工作台，保留现库、日志和备份（${dir}）。核对数据目录、权限和空间，用兼容的新版重试。恢复前先在副本上核对，勿覆盖现库。`,
    occupied: '工作台数据目录正在使用或无法确认锁，等待服务退出后重试',
  },
  en: {
    invalid: (file: string) =>
      `Cannot verify database format or integrity. Preserve the files and check permissions (${file})`,
    missing: (file: string) => `An existing database is missing. Check the data directory (${file})`,
    newer: (file: string, actual: number, target: number) =>
      `${file} is at version ${actual}. This app supports up to ${target}. Reinstall the newer app`,
    space: (dir: string) => `Not enough disk space. Free up space and retry (${dir})`,
    recovery: (dir: string) =>
      `Stop the console. Keep the databases, logs and backups (${dir}). Check the directory, permissions and space, then retry with a compatible release. Test recovery on a copy before replacing any files.`,
    occupied: 'The data directory is in use or its lock cannot be verified. Wait for the service to stop and retry',
  },
})
