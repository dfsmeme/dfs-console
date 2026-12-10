import { bilingual } from '@dfs/contracts'

export const hyperframesStillsCopy = bilingual({
  zh: {
    failedWhy: (reason: string | number | null | undefined) => `HyperFrames 截图失败：${reason}`,
    failed: 'HyperFrames 截图失败',
    timeout: (value: string | number | null | undefined) => `HyperFrames 截图超时（${value} 秒）`,
    short: (secondsCount: string | number | null | undefined, filesCount: string | number | null | undefined) =>
      `HyperFrames 截图少了：要 ${secondsCount} 张，拿到 ${filesCount} 张`,
  },
  en: {
    failedWhy: (reason: string | number | null | undefined) => `HyperFrames screenshot failed: ${reason}`,
    failed: 'HyperFrames screenshot failed',
    timeout: (value: string | number | null | undefined) => `HyperFrames screenshot timed out (${value}s)`,
    short: (secondsCount: string | number | null | undefined, filesCount: string | number | null | undefined) =>
      `HyperFrames returned too few screenshots: wanted ${secondsCount}, got ${filesCount}`,
  },
})
