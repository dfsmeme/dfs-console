import { bilingual } from '@dfs/contracts'

type Text = string | number | null | undefined

export const desktopUploadsCopy = bilingual({
  zh: {
    stalled: '上传长时间没有进展，请检查文件和连接后重试',
    selectionMismatch: '素材插件未确认所选附件。更新插件后重新选择文件',
    oldCancel: '未取消上传：旧版页面未提供原批次，文件仍可能上传。更新工作台和素材插件，保存后刷新页面重试',
    serverStatus: (status: Text) => `主机返回 ${status}`,
    filesOnly: 'dfsUploads 只收文件对象',
    reselectTitle: (name: Text) => `重新选择 ${name}`,
    trayUploading: (done: Text, total: Text) => `正在上传 ${done} / ${total}…`,
    trayFailed: (count: Text) => `上传失败 ${count} 个`,
    keepAwake: '上传时防止电脑休眠',
    resumed: (count: Text, name: Text) => `接着传 ${name} 的 ${count} 个文件`,
  },
  en: {
    stalled: 'Upload stalled. Check the file and connection, then try again',
    selectionMismatch: 'Assets did not confirm the selected attachments. Update the plugin and select the files again',
    oldCancel:
      'Upload not canceled. This older page omitted the original batch, so the file may still upload. Update the console and Assets, save changes, then refresh and retry',
    serverStatus: (status: Text) => `The host returned ${status}`,
    filesOnly: 'dfsUploads only accepts File objects',
    reselectTitle: (name: Text) => `Choose ${name} again`,
    trayUploading: (done: Text, total: Text) => `Uploading ${done} / ${total}…`,
    trayFailed: (count: Text) => `${count} uploads failed`,
    keepAwake: 'Keep the computer awake while uploading',
    resumed: (count: Text, name: Text) => `Continuing ${count} uploads to ${name}`,
  },
})
