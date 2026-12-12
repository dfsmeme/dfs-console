import { bilingual } from '@dfs/contracts'

export const hitCopy = bilingual({
  zh: {
    caption: '字幕',
    quoted: (text: string | number | null | undefined) => `「${text}」`,
    image: '图片',
    area: '画面区域',
  },
  en: {
    caption: 'Caption',
    quoted: (text: string | number | null | undefined) => `"${text}"`,
    image: 'Image',
    area: 'Frame area',
  },
})
