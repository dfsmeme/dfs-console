import { bilingual } from '@dfs/contracts'

export const packageBannerCopy = bilingual({
  zh: {
    changed: 'package.json 已修改，重新载入后生效',
    reload: '重新载入',
  },
  en: {
    changed: 'package.json changed. Reload to apply',
    reload: 'Reload',
  },
})
