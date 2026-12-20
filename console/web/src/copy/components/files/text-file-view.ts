import { bilingual } from '@dfs/contracts'

export const textFileViewCopy = bilingual({
  zh: {
    loading: '正在读取…',
    failed: '文件读取失败',
    missing: '文件不存在',
    missingDesc: '文件可能已重命名、移动或删除',
    retry: '重试',
    truncated: (shown: string, total: string) => `文件较大，只显示前 ${shown}（共 ${total}）`,
    download: '下载完整文件',
    rendered: '排版',
    source: '原文',
    updated: '文件已更新',
    reload: '重新载入',
    showInFiles: '在文件中显示',
    readOnly: '只读',
  },
  en: {
    loading: 'Loading…',
    failed: "Couldn't read this file",
    missing: 'File not found',
    missingDesc: 'It may have been renamed, moved, or deleted',
    retry: 'Retry',
    truncated: (shown: string, total: string) => `Large file; showing the first ${shown} of ${total}`,
    download: 'Download full file',
    rendered: 'Formatted',
    source: 'Source',
    updated: 'File changed',
    reload: 'Reload',
    showInFiles: 'Show in Files',
    readOnly: 'Read-only',
  },
})
