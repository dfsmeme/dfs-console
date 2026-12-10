import { bilingual } from '@dfs/contracts'

export const transcribeWorkerCopy = bilingual({
  zh: {
    ffmpegExit: (code: string | number | null | undefined) => `ffmpeg 退出码 ${code}`,
  },
  en: {
    ffmpegExit: (code: string | number | null | undefined) => `ffmpeg exit code ${code}`,
  },
})
