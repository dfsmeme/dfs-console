import { bilingual } from '@dfs/contracts'

export const opsCopy = bilingual({
  zh: {
    needField: (op: string, field: string) => `${op} 要给 ${field}`,
    badFormat: (what: string) => `${what} 的格式不对`,
    whatIssues: (what: string, issues: string) => `${what}：${issues}`,
  },
  en: {
    needField: (op: string, field: string) => `${op} needs ${field}`,
    badFormat: (what: string) => `${what} has the wrong format`,
    whatIssues: (what: string, issues: string) => `${what}: ${issues}`,
  },
})
