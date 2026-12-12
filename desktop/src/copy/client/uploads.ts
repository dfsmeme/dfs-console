import { bilingual } from '@dfs/contracts'

type Text = string | number | null | undefined

export const desktopUploadsCopy = bilingual({
  zh: {
    serverStatus: (status: Text) => `主机返回 ${status}`,
    filesOnly: 'dfsUploads 只收文件对象',
    reselectTitle: (name: Text) => `重新选择 ${name}`,
    trayUploading: (done: Text, total: Text) => `正在上传 ${done} / ${total}`,
    trayFailed: (count: Text) => `上传失败 ${count} 个`,
    keepAwake: '上传时不让电脑睡眠',
    quitTitle: '还有没传完的文件',
    quitBody: '退出后上传暂停，下次打开客户端会自动接着传。',
    quit: '退出',
    stay: '不退出',
    resumed: (count: Text, name: Text) => `接着传 ${name} 的 ${count} 个文件`,
  },
  en: {
    serverStatus: (status: Text) => `The host returned ${status}`,
    filesOnly: 'dfsUploads only accepts File objects',
    reselectTitle: (name: Text) => `Choose ${name} again`,
    trayUploading: (done: Text, total: Text) => `Uploading ${done} / ${total}`,
    trayFailed: (count: Text) => `${count} uploads failed`,
    keepAwake: 'Keep the computer awake while uploading',
    quitTitle: 'Some files haven’t finished uploading',
    quitBody: 'Uploads pause when you quit and continue automatically next time you open the client.',
    quit: 'Quit',
    stay: 'Don’t quit',
    resumed: (count: Text, name: Text) => `Continuing ${count} uploads to ${name}`,
  },
})
