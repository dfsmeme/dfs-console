import { bilingual } from '@dfs/contracts'

export const pullCopy = bilingual({
  zh: {
    sizeMismatch: (requestCount: string | number | null | undefined, bytes: string | number | null | undefined) =>
      `大小不一致：应为 ${requestCount} 字节，实际 ${bytes} 字节`,
    hashMismatch: '内容与素材库不一致（SHA-256 不同）',
    sizeExpected: (requestCount: string | number | null | undefined) => `大小不一致：应为 ${requestCount} 字节`,
    noFile: (status: string | number | null | undefined) => `素材库未返回文件（状态 ${status}）`,
    symlink: (repoPath: string | number | null | undefined) => `${repoPath} 是指向工程外的软链接，无法写入`,
    stopped: '已停止',
  },
  en: {
    sizeMismatch: (requestCount: string | number | null | undefined, bytes: string | number | null | undefined) =>
      `Size mismatch: expected ${requestCount} bytes, got ${bytes}`,
    hashMismatch: 'Content differs from the asset library (SHA-256 mismatch)',
    sizeExpected: (requestCount: string | number | null | undefined) => `Size mismatch: expected ${requestCount} bytes`,
    noFile: (status: string | number | null | undefined) => `The asset library returned no file (status ${status})`,
    symlink: (repoPath: string | number | null | undefined) =>
      `${repoPath} is a symlink outside the project and can't be written`,
    stopped: 'Stopped',
  },
})
