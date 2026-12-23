import { bilingual } from '@dfs/contracts'

export const uploadCenterCopy = bilingual({
  zh: {
    preparationTimeout: '准备上传超时，请检查素材库和桌面程序后重新选择文件',
    selectionUnsupported: '无法确认会话附件。请更新项目所在电脑的工作台和素材插件，保存后刷新，再重新选择文件',
    desktopSelectionUnsupported: '请更新桌面程序，保存后刷新，再重新选择会话附件',
    cancelUnsupported: '桌面程序不支持按原批次取消单个文件，文件仍可能上传。请更新桌面程序并重新打开工作台',
    cancelUnconfirmed: '未能确认取消，文件仍可能上传。请检查连接，确认桌面程序、工作台和素材插件已更新后重试',
    cancelLocalOnly: '仅从本机队列移除文件，项目端未确认取消。请检查连接，确认工作台和素材插件已更新后重试',
    cancelNotInBatch: '文件已不在原批次，可能已转到其他批次。其他批次的上传未取消',
    grantChanged: '原项目授权已失效，请重新选择文件并新建上传',
    storageMoving: '正在更换存储目录，完成后自动继续上传',
    readFailed: '文件读取失败：文件可能已移动或删除，需重新选择文件',
    serverStatus: (status: string | number | null | undefined) => `服务端返回 ${status}`,
    offline: '网络中断，稍后自动继续上传',
    serverSaveFailed: '服务端保存失败',
    leaveWhileUploading: '部分文件尚未上传完成，离开后需重新选择文件才能继续',
    missing: '找不到文件（文件可能已移动或删除，或磁盘已断开连接）',
    changed: '文件在上传期间已修改',
    busy: '文件正被其他程序占用，解除占用后自动继续上传',
    leased: '另一台设备正在上传此文件',
  },
  en: {
    preparationTimeout:
      'Upload preparation timed out. Check the asset library and desktop app, then select the files again',
    selectionUnsupported:
      'Couldn’t verify attachments. Update the console and Assets plugin on the project computer, save changes, reload and select the files again',
    desktopSelectionUnsupported: 'Update the desktop app, save changes, reload and select the attachments again',
    cancelUnsupported:
      'The desktop app can’t cancel an individual file in its original batch. The file may still upload. Update the app and reopen the console',
    cancelUnconfirmed:
      'Cancellation unconfirmed. The file may still upload. Check the connection and make sure the desktop app, console and Assets plugin are up to date before retrying',
    cancelLocalOnly:
      'File removed from the local queue only. Cancellation unconfirmed on the project computer. Check the connection and make sure the console and Assets plugin are up to date before retrying',
    cancelNotInBatch:
      'The file is no longer in the original batch and may have moved to another. Uploads in other batches were not cancelled',
    grantChanged: 'Project access has changed. Select the files again to start a new upload',
    storageMoving: "The storage folder is being changed. Upload continues automatically when it's done",
    readFailed: "Couldn't read the file: it may have been moved or deleted. Choose the file again",
    serverStatus: (status: string | number | null | undefined) => `The server returned ${status}`,
    offline: 'Network lost. Upload continues automatically',
    serverSaveFailed: "The server couldn't save it",
    leaveWhileUploading: 'Uploads are incomplete. Leaving this page will require selecting the files again to resume',
    missing: 'File not found. It may have been moved or deleted, or the drive disconnected',
    changed: 'The file changed during the upload',
    busy: 'Another program is using the file. Upload resumes automatically when the file is available',
    leased: 'Another device is uploading this file',
  },
})
