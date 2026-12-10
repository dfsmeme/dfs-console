import { bilingual } from '@dfs/contracts'

export const headerFitCopy = bilingual({
  zh: {
    summary: (tracks: string | number | null | undefined, items: string | number | null | undefined) =>
      `${tracks} 条轨道 · ${items} 个片段`,
    summaryShort: (tracks: string | number | null | undefined, items: string | number | null | undefined) =>
      `${tracks} 轨 · ${items} 段`,
    scanning: (percent: string | number | null | undefined) => `正在扫描 ${percent}`,
  },
  en: {
    summary: (tracks: string | number | null | undefined, items: string | number | null | undefined) =>
      `${tracks} tracks · ${items} clips`,
    summaryShort: (tracks: string | number | null | undefined, items: string | number | null | undefined) =>
      `${tracks} tracks · ${items} clips`,
    scanning: (percent: string | number | null | undefined) => `Scanning ${percent}`,
  },
})
