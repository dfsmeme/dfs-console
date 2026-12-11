import { bilingual } from '@dfs/contracts'

export const transcribeCopy = bilingual({
  zh: {
    interrupted: '插件已停止，转写中断',
    failed: '转写失败',
    failedWith: (message: string | number | null | undefined) => `转写失败：${message}`,
    workerExited: (reason: string, detail: string) => `转写进程意外退出（${reason}）${detail ? `：${detail}` : ''}`,
    exitCode: (code: number | null) => `退出码 ${code}`,
  },
  en: {
    interrupted: 'The plugin stopped and transcription was interrupted',
    failed: 'Transcription failed',
    failedWith: (message: string | number | null | undefined) => `Transcription failed: ${message}`,
    workerExited: (reason: string, detail: string) =>
      `The transcription process exited unexpectedly (${reason})${detail ? `: ${detail}` : ''}`,
    exitCode: (code: number | null) => `exit code ${code}`,
  },
})
