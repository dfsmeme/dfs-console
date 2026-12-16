import { bilingual } from '@dfs/contracts'

export const needsYouCopy = bilingual({
  zh: {
    runCommand: (command: string) => `运行 ${command}`,
    editFiles: (count: number) => `改 ${count} 个文件`,
    toolUse: (name: string) => `使用 ${name}`,
  },
  en: {
    runCommand: (command: string) => `Run ${command}`,
    editFiles: (count: number) => `Edit ${count} ${count === 1 ? 'file' : 'files'}`,
    toolUse: (name: string) => `Use ${name}`,
  },
})
