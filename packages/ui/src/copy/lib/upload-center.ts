import { bilingual } from '@dfs/contracts'

export const uploadCenterCopy = bilingual({
  zh: {
    selectionUnsupported: '无法确认会话附件。请更新项目所在电脑的工作台和素材插件，保存后刷新，再重新选择文件。',
    desktopSelectionUnsupported: '请更新桌面程序，保存后刷新，再重新选择会话附件。',
    cancelUnsupported: '桌面程序不支持按原批次取消单个文件，文件仍可能上传。请更新桌面程序并重新打开工作台。',
    cancelUnconfirmed: '未能确认取消，文件仍可能上传。请检查连接，确认桌面程序、工作台和素材插件已更新后再试。',
    cancelLocalOnly: '仅从本机队列移除了文件，项目端未确认取消。请检查连接，确认工作台和素材插件已更新后再试。',
    cancelNotInBatch: '文件已不在原批次，可能已转到其他批次。其他批次的上传未取消。',
    grantChanged: '原项目授权已失效，请重新选择文件并新建上传',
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
    selectionUnsupported:
      'Could not verify the attachments. Update the workbench and assets plugin on the project computer, save and refresh, then choose the files again.',
    desktopSelectionUnsupported: 'Update the desktop app, save and refresh, then choose the attachments again.',
    cancelUnsupported:
      'This desktop app cannot cancel a single file in its original batch. The file may still upload. Update the app and reopen the workbench.',
    cancelUnconfirmed:
      'Cancellation could not be confirmed. The file may still upload. Check the connection and update the desktop app, workbench and assets plugin before trying again.',
    cancelLocalOnly:
      'The file was removed from the local queue only. The project did not confirm cancellation. Check the connection and update the workbench and assets plugin before trying again.',
    cancelNotInBatch:
      'The file is no longer in the original batch. It may have moved to another batch. Uploads in other batches were left unchanged.',
    grantChanged: 'Project access has changed. Choose the files again to start a new upload.',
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
