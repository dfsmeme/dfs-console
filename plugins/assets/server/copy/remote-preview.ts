import { bilingual } from '@dfs/contracts'

export const remotePreviewCopy = bilingual({
  zh: {
    noFfmpeg: (machine: string) => `${machine} 上没有 ffmpeg，转不出预览`,
    failed: (machine: string, detail: string) => `${machine} 上转不出预览${detail ? `：${detail}` : ''}`,
    notMedia: '只有视频和音频有预览',
    changed: '预览在传的时候变了，再打开一次',
  },
  en: {
    noFfmpeg: (machine: string) => `ffmpeg isn't installed on ${machine}, so no preview could be made`,
    failed: (machine: string, detail: string) => `Couldn't make a preview on ${machine}${detail ? `: ${detail}` : ''}`,
    notMedia: 'Only video and audio have a preview',
    changed: 'The preview changed while it was being sent. Open it again',
  },
})
