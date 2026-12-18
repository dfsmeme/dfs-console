import { bilingual } from '@dfs/contracts'

export const providerModelPickerCopy = bilingual({
  zh: {
    agyDefault: '使用 agy 默认模型',
    modelLabel: (provider: string | number | null | undefined, label: string | number | null | undefined) =>
      `模型：${provider} ${label}`,
    labelSep: '，',
    effort: '推理强度',
  },
  en: {
    agyDefault: 'Use agy default',
    modelLabel: (provider: string | number | null | undefined, label: string | number | null | undefined) =>
      `Model: ${provider} ${label}`,
    labelSep: ', ',
    effort: 'Reasoning effort',
  },
})
