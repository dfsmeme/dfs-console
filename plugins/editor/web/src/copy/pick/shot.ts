import { bilingual } from '@dfs/contracts'

export const shotCopy = bilingual({
  zh: {
    status: (status: string | number | null | undefined) => `状态 ${status}`,
    unknown: '原因未知',
    noCanvas: '浏览器不支持 Canvas',
    encodeFailed: '图片编码失败',
  },
  en: {
    status: (status: string | number | null | undefined) => `Status ${status}`,
    unknown: 'Unknown reason',
    noCanvas: "The browser doesn't support Canvas",
    encodeFailed: "Couldn't encode the image",
  },
})
