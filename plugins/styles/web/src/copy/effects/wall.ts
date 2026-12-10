import { bilingual } from '@dfs/contracts'

export const effectWallCopy = bilingual({
  zh: {
    descriptionOnly: '只有描述',
    newEffect: '新建效果',
    library: '效果库',
    empty: '还没有效果',
    emptyHint: '看到好的动效就收进来：助手照着原件写描述，在试做台上做一段竖屏演示。改视频的时候再点名参照',
    loadFailed: '效果读取失败',
    loading: '正在读取效果…',
  },
  en: {
    descriptionOnly: 'Description only',
    newEffect: 'New effect',
    library: 'Effects',
    empty: 'No effects yet',
    emptyHint:
      'Save motion effects you like. The agent writes a description from the originals and builds a short portrait demo on the test bench. Name it as a reference when editing a video',
    loadFailed: "Couldn't load effects",
    loading: 'Loading effects…',
  },
})
