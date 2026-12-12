import { bilingual } from '@dfs/contracts'

export const materialDialogCopy = bilingual({
  zh: {
    notYet: '暂无',
    colonWhat: (what: string | number | null | undefined) => `：${what}`,
    change: '更换素材',
    link: '关联素材',
    title: (value: string | number | null | undefined, value2: string | number | null | undefined) =>
      `第 ${value} 条的配图素材${value2}`,
    prevHint: '上一个素材（←）',
    prev: '上一个素材',
    nextHint: '下一个素材（→）',
    next: '下一个素材',
    openInAssets: '在素材库中打开',
    segment: '片段',
    doubt: '存疑：',
    changeShort: '更换',
    linkShort: '关联',
    pickerTitle: (change: boolean, name: string) => `${change ? '更换' : '关联'}：${name}`,
    originalSize: '原尺寸',
    fit: '整张显示',
  },
  en: {
    notYet: 'Not yet',
    colonWhat: (what: string | number | null | undefined) => `: ${what}`,
    change: 'Change material',
    link: 'Link material',
    title: (value: string | number | null | undefined, value2: string | number | null | undefined) =>
      `Image materials of panel ${value}${value2}`,
    prevHint: 'Previous material (←)',
    prev: 'Previous material',
    nextHint: 'Next material (→)',
    next: 'Next material',
    openInAssets: 'Open in Assets',
    segment: 'Segment',
    doubt: 'Unsure:',
    changeShort: 'Change',
    linkShort: 'Link',
    pickerTitle: (change: boolean, name: string) => `${change ? 'Change' : 'Link'}: ${name}`,
    originalSize: 'Original size',
    fit: 'Fit to view',
  },
})
