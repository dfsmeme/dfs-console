import { bilingual } from '@dfs/contracts'

export const updatesCopy = bilingual({
  zh: {
    timedOut: (_000: string | number | null | undefined) => `更新超过 ${_000} 分钟未完成，已停止`,
    exitCode: (exitCode: string | number | null | undefined) => `更新命令退出码 ${exitCode}`,
    notFinished: '更新命令未完成',
    summaryReason: (summary: string | number | null | undefined, reason: string | number | null | undefined) =>
      `${summary}：${reason}`,
  },
  en: {
    timedOut: (_000: string | number | null | undefined) =>
      `The update didn't finish within ${_000} minutes and was stopped`,
    exitCode: (exitCode: string | number | null | undefined) => `Update command exit code ${exitCode}`,
    notFinished: "The update command didn't finish",
    summaryReason: (summary: string | number | null | undefined, reason: string | number | null | undefined) =>
      `${summary}: ${reason}`,
  },
})
