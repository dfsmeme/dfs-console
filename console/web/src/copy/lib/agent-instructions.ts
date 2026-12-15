import { bilingual } from '@dfs/contracts'

export const agentInstructionsCopy = bilingual({
  zh: {
    anyEngine: '有项目时',
    onlyEngines: (value: string | number | null | undefined) => `仅 ${value}`,
  },
  en: {
    anyEngine: 'With an engine project',
    onlyEngines: (value: string | number | null | undefined) => `${value} only`,
  },
})
