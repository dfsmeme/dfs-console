import { bilingual } from '@dfs/contracts'

export const exampleRailCopy = bilingual({
  zh: {
    viewExample: (name: string | number | null | undefined) => `看示例 ${name}`,
    examples: '这套风格的示例',
    noMedia: '示例里没有图片或视频',
    none: '还没有示例',
  },
  en: {
    viewExample: (name: string | number | null | undefined) => `View example ${name}`,
    examples: 'Examples of this style',
    noMedia: 'No images or videos in the examples',
    none: 'No examples yet',
  },
})
