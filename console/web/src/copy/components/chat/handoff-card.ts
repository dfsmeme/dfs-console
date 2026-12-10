import { bilingual } from '@dfs/contracts'

export const handoffCardCopy = bilingual({
  zh: {
    frameN: (frame: string | number | null | undefined) => `第 ${frame} 帧`,
    screenshots: (images: number) => `${images} 张截图`,
    omitted: (omitted: string | number | null | undefined) => `${omitted} 张超出上限，不发送`,
    picked: '选中',
    location: '位置',
    frame: '帧',
    framePrefix: '第',
    frameSuffix: '帧 ·',
    components: '组件',
    removeCard: '删除卡片',
    cardLabel: (title: string | number | null | undefined) => `交接卡片：${title}`,
    removeCardOf: (title: string | number | null | undefined) => `删除卡片：${title}`,
    viewLarge: (label: string | number | null | undefined) => `查看大图：${label}`,
  },
  en: {
    frameN: (frame: string | number | null | undefined) => `Frame ${frame}`,
    screenshots: (images: number) => `${images} ${images === 1 ? 'screenshot' : 'screenshots'}`,
    omitted: (omitted: string | number | null | undefined) => `${omitted} over the limit, not sent`,
    picked: 'Picked',
    location: 'Location',
    frame: 'Frame',
    framePrefix: 'Frame',
    frameSuffix: '·',
    components: 'Components',
    removeCard: 'Remove card',
    cardLabel: (title: string | number | null | undefined) => `Handoff card: ${title}`,
    removeCardOf: (title: string | number | null | undefined) => `Remove card: ${title}`,
    viewLarge: (label: string | number | null | undefined) => `View larger: ${label}`,
  },
})
