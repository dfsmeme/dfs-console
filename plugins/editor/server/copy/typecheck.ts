import { bilingual } from '@dfs/contracts'

export const typecheckCopy = bilingual({
  zh: {
    exitCode: (exitCode: string | number | null | undefined) => `tsc 退出码 ${exitCode}`,
    noTsc: '工程中没有 node_modules/.bin/tsc：未安装依赖或工程未使用 TypeScript',
  },
  en: {
    exitCode: (exitCode: string | number | null | undefined) => `tsc exit code ${exitCode}`,
    noTsc:
      "No node_modules/.bin/tsc in the project: dependencies aren't installed or the project doesn't use TypeScript",
  },
})
