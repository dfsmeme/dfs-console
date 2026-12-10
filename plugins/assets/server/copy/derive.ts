import { bilingual } from '@dfs/contracts'

export const deriveCopy = bilingual({
  zh: {
    ffmpegExit: (code: string | number | null | undefined) => `ffmpeg 退出码 ${code}`,
    pluginStopped: '素材插件已停止',
    transcodeFailed: '转码失败',
  },
  en: {
    ffmpegExit: (code: string | number | null | undefined) => `ffmpeg exit code ${code}`,
    pluginStopped: 'The assets plugin stopped',
    transcodeFailed: 'Transcoding failed',
  },
})
