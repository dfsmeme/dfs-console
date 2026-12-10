import { bilingual } from '@dfs/contracts'

export const transcribeCopy = bilingual({
  zh: {
    interrupted: '插件停了，转写被打断',
    failed: '转写没成功',
    failedWith: (message: string | number | null | undefined) => `转写没成功：${message}`,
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
