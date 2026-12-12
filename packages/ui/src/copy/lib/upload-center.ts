import { bilingual } from '@dfs/contracts'

export const uploadCenterCopy = bilingual({
  zh: {
    storageMoving: '正在更换存储目录，完成后自动继续上传',
    readFailed: '文件读取失败：文件可能已移动或删除，需重新选择文件',
    serverStatus: (status: string | number | null | undefined) => `服务端返回 ${status}`,
    offline: '网络中断，稍后自动继续上传',
    serverSaveFailed: '服务端保存失败',
    leaveWhileUploading: '还有文件没传完，离开后要重新选择文件才能继续',
    missing: '找不到文件（被移走、删掉，或所在的盘拔了）',
    changed: '文件在上传期间被改过',
    busy: '文件正被别的程序占用，关掉后自动接着传',
    leased: '另一台设备正在传这个文件',
  },
  en: {
    storageMoving: "The storage folder is being changed. Upload continues automatically when it's done",
    readFailed: "Couldn't read the file: it may have been moved or deleted. Choose the file again",
    serverStatus: (status: string | number | null | undefined) => `The server returned ${status}`,
    offline: 'Network lost. Upload continues automatically',
    serverSaveFailed: "The server couldn't save it",
    leaveWhileUploading: "Some files haven't finished uploading. After leaving you'll need to choose them again",
    missing: 'File not found (moved, deleted, or its drive was removed)',
    changed: 'The file changed during the upload',
    busy: 'Another program is using the file. Upload continues when it’s closed',
    leased: 'Another device is uploading this file',
  },
})
