import { bilingual } from '@dfs/contracts'

export const renderNamesCopy = bilingual({
  zh: {
    needName: '请填写成片名',
    noMp4: '成片名无需带 .mp4',
    badName: '成片名仅限字母、数字、_、-、.，以字母或数字开头，最多 80 个字符',
  },
  en: {
    needName: 'Enter an output name',
    noMp4: "The output name doesn't need .mp4",
    badName:
      'Output names may only use letters, digits, _, - and ., must start with a letter or digit, and be up to 80 characters',
  },
})
