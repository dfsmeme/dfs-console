import { bilingual } from '@dfs/contracts'

export const codexMappingCopy = bilingual({
  zh: {
    imageFailed: 'Codex 未能生成图片。',
    imageLimit: 'Codex 的图片生成额度已用完。',
    noImage: 'Codex 没有返回图片内容。',
    imageReference: 'Codex 只返回了图片位置，工作台无法预览。请在本机 Codex 会话中查看。',
    imageTooLarge: '图片超过 32 MiB，工作台未保存。请在本机 Codex 会话中查看。',
    invalidImage: 'Codex 返回的图片格式无效或不受支持。',
    imageStorage: '图片已生成，但工作台未能保存。请在本机 Codex 会话中查看，并检查存储空间和权限。',
    turnFailed: 'Codex 本轮出错',
    network: (network: string | number | null | undefined) => `网络：${network}`,
    fileSystem: (fileSystem: string | number | null | undefined) => `文件系统：${fileSystem}`,
    writeRequest: (grantRoot: string | number | null | undefined) => `请求写入 ${grantRoot}`,
    separator: '；',
  },
  en: {
    imageFailed: 'Codex could not generate the image.',
    imageLimit: 'Codex has reached the image generation limit.',
    noImage: 'Codex returned no image data.',
    imageReference: 'Codex returned only an image reference. Open the local Codex conversation to view it.',
    imageTooLarge: 'The image exceeds 32 MiB and was not saved here. Check the local Codex conversation.',
    invalidImage: 'Codex returned an invalid or unsupported image.',
    imageStorage:
      'The image was generated but could not be saved here. Check the local Codex conversation, disk space and permissions.',
    turnFailed: 'Codex failed in this turn',
    network: (network: string | number | null | undefined) => `Network: ${network}`,
    fileSystem: (fileSystem: string | number | null | undefined) => `File system: ${fileSystem}`,
    writeRequest: (grantRoot: string | number | null | undefined) => `Requests write access to ${grantRoot}`,
    separator: '; ',
  },
})
