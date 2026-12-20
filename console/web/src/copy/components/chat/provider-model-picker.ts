import { bilingual } from '@dfs/contracts'

export const providerModelPickerCopy = bilingual({
  zh: {
    choose: '选择模型',
    agyDefault: '使用 agy 默认模型',
    modelLabel: (provider: string | number | null | undefined, label: string | number | null | undefined) =>
      `模型：${provider} ${label}`,
    labelSep: '，',
    effort: '推理强度',
  },
  en: {
    choose: 'Choose model',
    agyDefault: 'Use agy default',
    modelLabel: (provider: string | number | null | undefined, label: string | number | null | undefined) =>
      `Model: ${provider} ${label}`,
    labelSep: ', ',
    effort: 'Reasoning effort',
  },
})
