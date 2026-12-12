import { bilingual } from '@dfs/contracts'

export const textFileViewCopy = bilingual({
  zh: {
    loading: '正在读取…',
    failed: '读不出这个文件',
    missing: '文件已不在',
    missingDesc: '可能被改名、移走或删除了',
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
    missing: 'File is gone',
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
