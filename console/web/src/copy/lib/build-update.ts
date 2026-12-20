import { bilingual } from '@dfs/contracts'

export const buildUpdateCopy = bilingual({
  zh: {
    updated: '工作台已更新',
    refresh: '刷新',
    stale: '主机已更新，刷新后继续使用',
    keep: '主机已更新，保存后刷新',
    maintenance: '主机正在更新，暂时无法保存',
    verifying: '主机正在核验新版本，暂时无法保存',
    stopping: '主机即将停止，暂时无法保存',
  },
  en: {
    updated: 'The console was updated',
    refresh: 'Refresh',
    stale: 'Host updated. Refresh to continue',
    keep: 'The host was updated. Save, then refresh',
    maintenance: 'Host update in progress. Saving is unavailable',
    verifying: 'Host verifying new version. Saving is unavailable',
    stopping: 'Host shutting down. Saving is unavailable',
  },
})
