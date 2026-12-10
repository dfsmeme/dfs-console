import { bilingual } from '@dfs/contracts'

export const tracksCopy = bilingual({
  zh: {
    text: '文字和组件',
    image: '图片',
    video: '视频',
    audio: '音频',
    andMore: (value: string | number | null | undefined, namesCount: string | number | null | undefined) =>
      `${value} 等 ${namesCount} 张`,
  },
  en: {
    text: 'Text and components',
    image: 'Images',
    video: 'Video',
    audio: 'Audio',
    andMore: (value: string | number | null | undefined, namesCount: string | number | null | undefined) =>
      `${value} and ${namesCount} more`,
  },
})
