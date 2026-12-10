import { bilingual } from '@dfs/contracts'

export const settingsCopy = bilingual({
  zh: {
    badFormat: '格式无效',
    notFound: '设置项不存在',
    envOverride: (name: string | number | null | undefined) => `由环境变量 ${name} 指定，无法在此修改`,
    noRestart: '这项设置无需重启',
  },
  en: {
    badFormat: 'Invalid format',
    notFound: 'Setting not found',
    envOverride: (name: string | number | null | undefined) =>
      `Set by environment variable ${name}, can't be changed here`,
    noRestart: "This setting doesn't need a restart",
  },
})
