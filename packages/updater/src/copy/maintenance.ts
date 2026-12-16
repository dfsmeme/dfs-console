import { bilingual } from '@dfs/contracts'

export const maintenanceCopy = bilingual({
  zh: {
    installing: (version: string) => `维护时段：主机空着，装 v${version}`,
    waiting: (reason: string) => `维护时段：这次不装，${reason}，10 分钟后再看`,
  },
  en: {
    installing: (version: string) => `Maintenance window: the host is idle, installing v${version}`,
    waiting: (reason: string) => `Maintenance window: not now, ${reason}. Checking again in 10 minutes`,
  },
})
