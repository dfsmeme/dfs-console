import { bilingual } from '@dfs/contracts'

export const remotePreviewCopy = bilingual({
  zh: {
    noFfmpeg: (machine: string) => `${machine} 上缺少 ffmpeg，无法生成预览`,
    failed: (machine: string, detail: string) => `${machine} 上生成预览失败${detail ? `：${detail}` : ''}`,
    notMedia: '只有视频和音频有预览',
    changed: '预览在传输期间已更改，需重新打开',
  },
  en: {
    noFfmpeg: (machine: string) => `ffmpeg isn't installed on ${machine}, so no preview could be made`,
    failed: (machine: string, detail: string) => `Couldn't make a preview on ${machine}${detail ? `: ${detail}` : ''}`,
    notMedia: 'Only video and audio have a preview',
    changed: 'The preview changed during transfer. Reopen it',
  },
})
