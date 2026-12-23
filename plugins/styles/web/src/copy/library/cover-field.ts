import { bilingual } from '@dfs/contracts'

export const coverFieldCopy = bilingual({
  zh: {
    badType: '封面需为 PNG、JPEG 或 WebP 图片',
    tooBig: (LIMIT_MB: string | number | null | undefined) => `封面最大 ${LIMIT_MB} MB`,
    cover: '封面',
    change: '更换封面',
    upload: '上传封面',
    remove: '移除封面',
  },
  en: {
    badType: 'The cover must be a PNG, JPEG or WebP image',
    tooBig: (LIMIT_MB: string | number | null | undefined) => `The cover can be up to ${LIMIT_MB} MB`,
    cover: 'Cover',
    change: 'Change cover',
    upload: 'Upload cover',
    remove: 'Remove cover',
  },
})
