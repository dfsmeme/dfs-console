import { bilingual } from '@dfs/contracts'

export const useBoardCopy = bilingual({
  zh: {
    updated: (error: string | number | null | undefined) => `${error}，已更新为最新版本`,
    removedFromFrame: (value: string | number | null | undefined) => `画面稿中已移除 ${value}`,
    writeFailed: (reason: string | number | null | undefined) => `写入失败：${reason}`,
  },
  en: {
    updated: (error: string | number | null | undefined) => `${error}. Updated to the latest version`,
    removedFromFrame: (value: string | number | null | undefined) => `Removed from the frame: ${value}`,
    writeFailed: (reason: string | number | null | undefined) => `Couldn't write: ${reason}`,
  },
})
