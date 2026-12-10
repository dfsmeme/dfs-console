import { bilingual } from '@dfs/contracts'

export const buildStatusCopy = bilingual({
  zh: {
    roughPanel: '还没有设计镜头的关键帧',
    roughShot: '还没有关键帧',
    designedPanel: '每个镜头都有关键帧，设计后没有改动',
    designedShot: '已有关键帧，设计后没有改动',
    stalePanel: '设计以后，下面几处有改动',
    staleShot: '设计以后，下面几处有改动',
    builtPanel: '样片里，镜头都已按现在的内容做好',
    builtShot: '样片已按现在的内容做好',
    builtStale: '样片做好以后，下面几处有改动',
    notBuilt: '样片里还没有做',
    more: (rest: string | number | null | undefined) => `还有 ${rest} 处`,
  },
  en: {
    roughPanel: 'No keyframes designed for the shots yet',
    roughShot: 'No keyframe yet',
    designedPanel: 'Every shot has a keyframe, unchanged since design',
    designedShot: 'Has a keyframe, unchanged since design',
    stalePanel: 'Changed since design:',
    staleShot: 'Changed since design:',
    builtPanel: 'All shots in the sample are built from the current content',
    builtShot: 'The sample is built from the current content',
    builtStale: 'Changed since the sample was built:',
    notBuilt: 'Not in the sample yet',
    more: (rest: string | number | null | undefined) => `${rest} more`,
  },
})
