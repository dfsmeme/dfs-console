import { bilingual } from '@dfs/contracts'

export const composerPermissionsCopy = bilingual({
  zh: {
    permissionMode: '权限模式',
    modeLabel: (label: string | number | null | undefined) => `权限模式：${label}`,
    modePrefix: '权限模式：',
  },
  en: {
    permissionMode: 'Permission mode',
    modeLabel: (label: string | number | null | undefined) => `Permission mode: ${label}`,
    modePrefix: 'Permission mode: ',
  },
})
