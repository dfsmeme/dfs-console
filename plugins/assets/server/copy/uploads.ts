import { bilingual } from '@dfs/contracts'

export const uploadsCopy = bilingual({
  zh: {
    uploadGone: '上传记录不存在，可能已放弃：需重新选择文件上传',
    diskFull: '存储所在磁盘已满',
    noWritePermission: '存储目录写入失败：没有权限',
    tooManyBytes: '收到的字节数超过文件大小',
    emptyName: '文件名不能为空',
    emptyFile: '文件为空',
    tooLarge: '文件过大',
    badFolder: '文件夹路径无效：格式需为"文件夹/…/文件名"',
    uploadFailed: '上传失败',
    offsetMismatch: (mismatch: string | number | null | undefined) => `续传位置不一致：已收到 ${mismatch} 字节`,
  },
  en: {
    uploadGone: "The upload record doesn't exist and may have been abandoned. Choose the file again to upload",
    diskFull: 'The storage disk is full',
    noWritePermission: "Can't write to the storage folder: permission denied",
    tooManyBytes: 'Received more bytes than the file size',
    emptyName: "The file name can't be empty",
    emptyFile: 'The file is empty',
    tooLarge: 'The file is too large',
    badFolder: 'Invalid folder path: use "folder/…/file name"',
    uploadFailed: 'Upload failed',
    offsetMismatch: (mismatch: string | number | null | undefined) =>
      `Resume offset doesn't match: ${mismatch} bytes received so far`,
  },
})
