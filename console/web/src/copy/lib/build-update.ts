import { bilingual } from '@dfs/contracts'

export const buildUpdateCopy = bilingual({
  zh: {
    updated: '工作台已更新',
    refresh: '刷新',
    stale: '主机已更新，刷新后再用',
    keep: '主机已更新，保存后刷新',
    maintenance: '主机更新中，暂时不能保存',
    verifying: '主机在核验新版，暂时不能保存',
    stopping: '主机要停了，暂时不能保存',
  },
  en: {
    updated: 'The console was updated',
    refresh: 'Refresh',
    stale: 'The host was updated. Refresh to keep going',
    keep: 'The host was updated. Save, then refresh',
    maintenance: 'The host is updating. Saving is paused',
    verifying: 'The host is checking the new version. Saving is paused',
    stopping: 'The host is about to stop. Saving is paused',
  },
})
