import { bilingual } from '@dfs/contracts'

export const blobsCopy = bilingual({
  zh: {
    badHash: (hash: string | number | null | undefined) => `内容哈希不对：${hash}`,
  },
  en: {
    badHash: (hash: string | number | null | undefined) => `Content hash doesn't match: ${hash}`,
  },
})
