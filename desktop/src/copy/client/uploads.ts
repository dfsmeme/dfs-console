import { bilingual } from '@dfs/contracts'

type Text = string | number | null | undefined

export const desktopUploadsCopy = bilingual({
  zh: {
    selectionMismatch: '素材插件未确认这次附件选择，请更新后重新选择文件。',
    oldCancel: '未取消这个文件。旧页面没有提供原批次，文件仍可能上传。请更新工作台和素材插件，保存后刷新页面再试。',
    serverStatus: (status: Text) => `主机返回 ${status}`,
    filesOnly: 'dfsUploads 只收文件对象',
    reselectTitle: (name: Text) => `重新选择 ${name}`,
    trayUploading: (done: Text, total: Text) => `正在上传 ${done} / ${total}`,
    trayFailed: (count: Text) => `上传失败 ${count} 个`,
    keepAwake: '上传时不让电脑睡眠',
    resumed: (count: Text, name: Text) => `接着传 ${name} 的 ${count} 个文件`,
  },
  en: {
    selectionMismatch: 'The assets plugin did not confirm these attachments. Update it, then choose the files again.',
    oldCancel:
      'The file was not cancelled and may still upload. This page did not specify the original batch. Update the workbench and assets plugin, save your work, then refresh the page and try again.',
    serverStatus: (status: Text) => `The host returned ${status}`,
    filesOnly: 'dfsUploads only accepts File objects',
    reselectTitle: (name: Text) => `Choose ${name} again`,
    trayUploading: (done: Text, total: Text) => `Uploading ${done} / ${total}`,
    trayFailed: (count: Text) => `${count} uploads failed`,
    keepAwake: 'Keep the computer awake while uploading',
    resumed: (count: Text, name: Text) => `Continuing ${count} uploads to ${name}`,
  },
})
