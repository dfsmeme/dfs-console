import { bilingual } from '@dfs/contracts'

export const codexMappingCopy = bilingual({
  zh: {
    turnFailed: 'Codex 本轮失败',
    network: (network: string | number | null | undefined) => `网络：${network}`,
    fileSystem: (fileSystem: string | number | null | undefined) => `文件系统：${fileSystem}`,
    writeRequest: (grantRoot: string | number | null | undefined) => `请求写入 ${grantRoot}`,
    separator: '；',
  },
  en: {
    turnFailed: 'Codex failed in this turn',
    network: (network: string | number | null | undefined) => `Network: ${network}`,
    fileSystem: (fileSystem: string | number | null | undefined) => `File system: ${fileSystem}`,
    writeRequest: (grantRoot: string | number | null | undefined) => `Requests write access to ${grantRoot}`,
    separator: '; ',
  },
})
