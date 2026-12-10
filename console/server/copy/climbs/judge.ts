import { bilingual } from '@dfs/contracts'

export const judgeCopy = bilingual({
  zh: {
    counts: (
      critical: string | number | null | undefined,
      major: string | number | null | undefined,
      minor: string | number | null | undefined,
    ) => `严重 ${critical}、一般 ${major}、建议 ${minor}`,
    measuredChecks: '量化检查',
    fewest: (counts: string | number | null | undefined) => `${counts}，问题最少`,
    failedChecks: (checks: string | number | null | undefined, failed: string | number | null | undefined) =>
      `${checks}没过 ${failed} 项`,
    noneBetter: '改过的几轮都没有比原样好',
    fewerIssues: (fewer: string | number | null | undefined) => `比原样少 ${fewer} 个严重和一般的问题`,
    separator: '；',
  },
  en: {
    counts: (
      critical: string | number | null | undefined,
      major: string | number | null | undefined,
      minor: string | number | null | undefined,
    ) => `${critical} critical, ${major} major, ${minor} minor`,
    measuredChecks: 'Measured checks',
    fewest: (counts: string | number | null | undefined) => `${counts}, the fewest issues`,
    failedChecks: (checks: string | number | null | undefined, failed: string | number | null | undefined) =>
      `${checks}: ${failed} failed`,
    noneBetter: 'None of the changed rounds is better than the original',
    fewerIssues: (fewer: string | number | null | undefined) =>
      `${fewer} fewer critical and major issues than the original`,
    separator: '; ',
  },
})
