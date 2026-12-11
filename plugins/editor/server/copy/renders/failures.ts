import { bilingual } from '@dfs/contracts'

export const renderFailuresCopy = bilingual({
  zh: {
    interrupted: '出片中断：出片进程已结束，可能是机器重启或进程被结束',
    exitCode: (exitCode: string | number | null | undefined) => `（退出码 ${exitCode}）`,
    crashed: (exit: string | number | null | undefined) => `出片进程异常退出${exit}，详见日志`,
    stageFailed: (stage: string | number | null | undefined, exit: string | number | null | undefined) =>
      `「${stage}」阶段失败${exit}，详见日志`,
  },
  en: {
    interrupted:
      'Render interrupted: the render process ended, maybe because the computer restarted or the process was killed',
    exitCode: (exitCode: string | number | null | undefined) => `(exit code ${exitCode})`,
    crashed: (exit: string | number | null | undefined) => `The render process exited abnormally${exit}. See the log`,
    stageFailed: (stage: string | number | null | undefined, exit: string | number | null | undefined) =>
      `Failed in stage "${stage}"${exit}. See the log`,
  },
})
