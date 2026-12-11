import { bilingual } from '@dfs/contracts'

export const storageMoveCopy = bilingual({
  zh: {
    diskFull: '磁盘已满',
    quota: '超出磁盘配额',
    denied: '没有权限',
    readOnly: '磁盘为只读',
    io: '读写错误',
    noFile: '文件不存在',
    exists: '已存在同名文件',
    notEmpty: '目录非空',
    busy: '文件被占用',
    crossDevice: '不在同一块盘',
    nameTooLong: '路径太长',
    tooManyOpen: '打开的文件太多',
    errno: (code: string | number | null | undefined, code2: string | number | null | undefined) =>
      `${code}（${code2}）`,
    actionFailed: (
      action: string | number | null | undefined,
      rel: string | number | null | undefined,
      error: string | number | null | undefined,
    ) => `${action} ${rel} 失败：${error}`,
    read: '读取',
    moveFailed: (prefix: string | number | null | undefined, error: string | number | null | undefined) =>
      `移动 ${prefix} 失败：${error}`,
    clear: '清空',
    create: '创建',
    copy: '复制',
    verify: '核对',
    mismatch: (rel: string | number | null | undefined) => `核对 ${rel} 失败：复制后的内容与原文件不一致`,
  },
  en: {
    diskFull: 'Disk full',
    quota: 'Disk quota exceeded',
    denied: 'Permission denied',
    readOnly: 'The disk is read-only',
    io: 'Read/write error',
    noFile: 'File not found',
    exists: 'A file with the same name exists',
    notEmpty: 'Folder not empty',
    busy: 'File in use',
    crossDevice: 'Not on the same disk',
    nameTooLong: 'Path too long',
    tooManyOpen: 'Too many open files',
    errno: (code: string | number | null | undefined, code2: string | number | null | undefined) =>
      `${code} (${code2})`,
    actionFailed: (
      action: string | number | null | undefined,
      rel: string | number | null | undefined,
      error: string | number | null | undefined,
    ) => `Failed to ${action} ${rel}: ${error}`,
    read: 'read',
    moveFailed: (prefix: string | number | null | undefined, error: string | number | null | undefined) =>
      `Failed to move ${prefix}: ${error}`,
    clear: 'clear',
    create: 'create',
    copy: 'copy',
    verify: 'verify',
    mismatch: (rel: string | number | null | undefined) =>
      `Verifying ${rel} failed: the copy doesn't match the original`,
  },
})
