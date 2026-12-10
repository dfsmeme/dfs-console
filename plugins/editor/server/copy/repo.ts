import { bilingual } from '@dfs/contracts'

export const repoCopy = bilingual({
  zh: {
    noDir: (resolved: string | number | null | undefined) => `目录不存在：${resolved}`,
    notDir: (resolved: string | number | null | undefined) => `不是目录：${resolved}`,
    notRemotion: (remotionDir: string | number | null | undefined) =>
      `不是 Remotion 工程：${remotionDir} 中没有依赖 remotion 的 package.json`,
    noEntry: (remotionDir: string | number | null | undefined, value: string | number | null | undefined) =>
      `未找到入口文件：${remotionDir} 中没有 ${value}`,
    entryMissing: (entry: string | number | null | undefined) =>
      `未找到入口文件：remotion.config 指定的 ${entry} 不存在`,
  },
  en: {
    noDir: (resolved: string | number | null | undefined) => `Directory doesn't exist: ${resolved}`,
    notDir: (resolved: string | number | null | undefined) => `Not a directory: ${resolved}`,
    notRemotion: (remotionDir: string | number | null | undefined) =>
      `Not a Remotion project: ${remotionDir} has no package.json depending on remotion`,
    noEntry: (remotionDir: string | number | null | undefined, value: string | number | null | undefined) =>
      `Entry file not found: ${remotionDir} has none of ${value}`,
    entryMissing: (entry: string | number | null | undefined) =>
      `Entry file not found: ${entry} set in remotion.config doesn't exist`,
  },
})
