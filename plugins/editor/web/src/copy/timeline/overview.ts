import { bilingual } from '@dfs/contracts'

export const overviewCopy = bilingual({
  zh: {
    label: '全片',
    timeFrame: (time: string, frame: number) => `${time}，第 ${frame} 帧`,
  },
  en: {
    label: 'Whole video',
    timeFrame: (time: string, frame: number) => `${time}, frame ${frame}`,
  },
})
