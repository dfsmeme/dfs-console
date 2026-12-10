import { bilingual } from '@dfs/contracts'

export const providerModelPickerCopy = bilingual({
  zh: {
    modelLabel: (provider: string | number | null | undefined, label: string | number | null | undefined) =>
      `模型：${provider} ${label}`,
    labelSep: '，',
    effort: '推理强度',
  },
  en: {
    modelLabel: (provider: string | number | null | undefined, label: string | number | null | undefined) =>
      `Model: ${provider} ${label}`,
    labelSep: ', ',
    effort: 'Reasoning effort',
  },
})
