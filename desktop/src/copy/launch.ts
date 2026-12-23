import { bilingual } from '@dfs/contracts'

export const launchCopy = bilingual({
  zh: {
    personal: '自用版',
    release: '发布版',
    idle: '没有会话在进行',
    running: (running: string | number | null | undefined) => `${running} 个会话在进行`,
    waiting: (waiting: string | number | null | undefined) => `${waiting} 个会话等待回应`,
    quitBusy: (running: string | number | null | undefined) => `有 ${running} 个会话正在进行，退出将中断它们`,
    updateBusy: (running: string | number | null | undefined) => `有 ${running} 个会话正在进行，重启更新将中断它们`,
    quitUploads: (count: string | number | null | undefined) => `${count} 个文件尚未上传完成，下次打开时将继续上传`,
  },
  en: {
    personal: 'Personal',
    release: 'Release',
    idle: 'No chats running',
    running: (running: string | number | null | undefined) => `${running} ${running === 1 ? 'chat' : 'chats'} running`,
    waiting: (waiting: string | number | null | undefined) => `${waiting} waiting for reply`,
    quitUploads: (count: string | number | null | undefined) =>
      count === 1
        ? '1 upload is incomplete. It will resume when the app reopens'
        : `${count} uploads are incomplete. They will resume when the app reopens`,
    quitBusy: (running: string | number | null | undefined) =>
      `${running === 1 ? '1 chat is' : `${running} chats are`} running. Quitting will interrupt them`,
    updateBusy: (running: string | number | null | undefined) =>
      `${running === 1 ? '1 chat is' : `${running} chats are`} running. Restarting to update will interrupt them`,
  },
})
