import { bilingual } from '@dfs/contracts'

export const modesCopy = bilingual({
  zh: {
    supervised: '每次询问',
    autoAcceptEdits: '自动接受文件修改',
    auto: '由助手判断',
    fullAccess: '全部放行',
  },
  en: {
    supervised: 'Ask every time',
    autoAcceptEdits: 'Auto-accept edits',
    auto: 'Agent decides',
    fullAccess: 'Full access',
  },
})
