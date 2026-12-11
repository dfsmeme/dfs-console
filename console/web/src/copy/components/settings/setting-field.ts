import { bilingual } from '@dfs/contracts'

export const settingFieldCopy = bilingual({
  zh: {
    withUnit: (label: string | number | null | undefined, suffix: string | number | null | undefined) =>
      `${label}（${suffix}）`,
    defaultOption: (label: string | number | null | undefined) => `${label}（默认）`,
    colon: '：',
    envPrefix: '由环境变量',
    envSuffix: '指定；如需在此修改，请先去掉该变量并重启工作台',
    choose: '选择…',
    chooseFor: (label: string | number | null | undefined) => `选择${label}`,
  },
  en: {
    withUnit: (label: string | number | null | undefined, suffix: string | number | null | undefined) =>
      `${label} (${suffix})`,
    defaultOption: (label: string | number | null | undefined) => `${label} (default)`,
    colon: ': ',
    envPrefix: 'Set by the environment variable',
    envSuffix: '— remove it and restart the console to change it here',
    choose: 'Choose…',
    chooseFor: (label: string | number | null | undefined) => `Choose ${label}`,
  },
})
