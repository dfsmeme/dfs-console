import { bilingual } from '@dfs/contracts'
export const scanCopy = bilingual({
  zh: {
    hidden: '隐藏项',
    cache: '缓存或临时目录',
    temporary: '系统或临时文件',
    unreadable: '无法读取',
    unsupported: '不支持的媒体格式',
    limit: '目录过大，请分批选择子目录',
  },
  en: {
    hidden: 'Hidden item',
    cache: 'Cache or temporary folder',
    temporary: 'System or temporary file',
    unreadable: 'Cannot read',
    unsupported: 'Unsupported media format',
    limit: 'Folder too large. Select smaller subfolders.',
  },
})
