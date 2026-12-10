import { bilingual } from '@dfs/contracts'

export const materialThumbCopy = bilingual({
  zh: {
    notYet: '暂无',
    doubt: (doubt: string | number | null | undefined) => `存疑：${doubt}`,
    playSegment: '播放片段',
    view: '查看素材',
    link: '关联素材',
    labelMaterial: (label: string | number | null | undefined, material: string | number | null | undefined) =>
      `${label}：${material}`,
    all: (materialsCount: string | number | null | undefined) => `全部配图素材（${materialsCount} 个）`,
  },
  en: {
    notYet: 'Not yet',
    doubt: (doubt: string | number | null | undefined) => `Unsure: ${doubt}`,
    playSegment: 'Play segment',
    view: 'View material',
    link: 'Link material',
    labelMaterial: (label: string | number | null | undefined, material: string | number | null | undefined) =>
      `${label}: ${material}`,
    all: (materialsCount: string | number | null | undefined) => `All image materials (${materialsCount})`,
  },
})
