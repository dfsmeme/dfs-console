import { bilingual } from '@dfs/contracts'

export const gitCopy = bilingual({
  zh: {
    failed: (
      value: string | number | null | undefined,
      value2: string | number | null | undefined,
      value3: string | number | null | undefined,
    ) => `git ${value} 失败（${value2}）：${value3}`,
    terminated: '已终止',
    noGit: '未找到 git',
    noDirectory: (dir: string) => `工程目录不存在：${dir}`,
  },
  en: {
    failed: (
      value: string | number | null | undefined,
      value2: string | number | null | undefined,
      value3: string | number | null | undefined,
    ) => `git ${value} failed (${value2}): ${value3}`,
    terminated: 'terminated',
    noGit: 'git not found',
    noDirectory: (dir: string) => `Project folder not found: ${dir}`,
  },
})
