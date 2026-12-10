import { bilingual } from '@dfs/contracts'

export const fileLinksCopy = bilingual({
  zh: {
    outside: (path: string | number | null | undefined) => `工程外的文件：${path}`,
    notFound: (line: string | number | null | undefined) => `工程中未找到 ${line}`,
    inProject: (path: string | number | null | undefined) => `工程中的路径：${path}`,
  },
  en: {
    outside: (path: string | number | null | undefined) => `File outside the project: ${path}`,
    notFound: (line: string | number | null | undefined) => `${line} not found in the project`,
    inProject: (path: string | number | null | undefined) => `Path in the project: ${path}`,
  },
})
