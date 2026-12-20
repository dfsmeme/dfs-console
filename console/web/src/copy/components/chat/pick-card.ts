import { bilingual } from '@dfs/contracts'

export const pickCardCopy = bilingual({
  zh: {
    picked: '选中位置',
    viewLarge: '查看大图：选中时的截图',
    screenshot: '选中时的截图',
    framePrefix: '第',
    frameSuffix: '帧 ·',
    inComponents: (components: string | number | null | undefined) => `所在组件：${components}`,
  },
  en: {
    picked: 'Selected location',
    viewLarge: 'View larger: screenshot when picked',
    screenshot: 'Screenshot when picked',
    framePrefix: 'Frame',
    frameSuffix: '·',
    inComponents: (components: string | number | null | undefined) => `Components: ${components}`,
  },
})
