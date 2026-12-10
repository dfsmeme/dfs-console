import { bilingual } from '@dfs/contracts'

export const uploadsCopy = bilingual({
  zh: {
    storageMoving: '正在更换存储目录，完成后自动继续上传',
    readFailed: '文件读取失败：文件可能已移动或删除，需重新选择文件',
    serverStatus: (status: string | number | null | undefined) => `服务端返回 ${status}`,
    offline: '网络中断',
    pickAgain: '需重新选择这个文件才能继续上传',
    serverSaveFailed: '服务端保存失败',
    offlineRetry: '网络中断，稍后自动继续上传',
  },
  en: {
    storageMoving: "The storage folder is being changed. Upload continues automatically when it's done",
    readFailed: "Couldn't read the file: it may have been moved or deleted. Choose the file again",
    serverStatus: (status: string | number | null | undefined) => `The server returned ${status}`,
    offline: 'Network lost',
    pickAgain: 'Choose this file again to resume uploading',
    serverSaveFailed: "The server couldn't save it",
    offlineRetry: 'Network lost. Upload continues automatically',
  },
})
