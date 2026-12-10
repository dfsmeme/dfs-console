import { bilingual } from '@dfs/contracts'

export const mediaCopy = bilingual({
  zh: {
    missing: (relative: string | number | null | undefined) => `缺少：${relative}`,
    cantOpen: (relative: string | number | null | undefined) => `无法打开：${relative}`,
    missingAsset: (id: string | number | null | undefined) => `缺少素材：${id}`,
    notMedia: (name: string | number | null | undefined) => `不是图片或视频：${name}`,
    cantGrab: (label: string | number | null | undefined) => `无法截取画面：${label}`,
  },
  en: {
    missing: (relative: string | number | null | undefined) => `Missing: ${relative}`,
    cantOpen: (relative: string | number | null | undefined) => `Can't open: ${relative}`,
    missingAsset: (id: string | number | null | undefined) => `Missing asset: ${id}`,
    notMedia: (name: string | number | null | undefined) => `Not an image or video: ${name}`,
    cantGrab: (label: string | number | null | undefined) => `Can't grab a frame: ${label}`,
  },
})
