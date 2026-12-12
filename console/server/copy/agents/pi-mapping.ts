import { bilingual } from '@dfs/contracts'

export const piMappingCopy = bilingual({
  zh: {
    defaultModel: (id: string | number | null | undefined) => `默认 · ${id}`,
    extensionQuestion: '扩展的提问',
    yes: '是',
    no: '否',
  },
  en: {
    defaultModel: (id: string | number | null | undefined) => `Default · ${id}`,
    extensionQuestion: 'Extension question',
    yes: 'Yes',
    no: 'No',
  },
})
