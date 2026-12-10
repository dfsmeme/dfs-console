import { bilingual } from '@dfs/contracts'

export const scrubberCopy = bilingual({
  zh: {
    progress: '进度',
    timeFrame: (fps: string | number | null | undefined, frame: string | number | null | undefined) =>
      `${fps}，第 ${frame} 帧`,
    frames: '帧',
  },
  en: {
    progress: 'Progress',
    timeFrame: (fps: string | number | null | undefined, frame: string | number | null | undefined) =>
      `${fps}, frame ${frame}`,
    frames: 'Frames',
  },
})
