import { bilingual } from '@dfs/contracts'

export const launchCopy = bilingual({
  zh: {
    personal: '自用版',
    release: '发布版',
    idle: '没有对话在进行',
    running: (running: string | number | null | undefined) => `${running} 个对话在进行`,
    waiting: (waiting: string | number | null | undefined) => `${waiting} 个在等你回答`,
    quitBusy: (running: string | number | null | undefined) => `有 ${running} 个对话正在进行，退出会打断它们。`,
    bySignal: (signal: string | number | null | undefined) => `被信号 ${signal} 停掉`,
    crashed: (how: string | number | null | undefined, logFile: string | number | null | undefined) =>
      `工作台服务${how}。日志在 ${logFile}`,
    exited: (code: number | null) => `退出了（代码 ${code ?? '无'}）`,
  },
  en: {
    personal: 'Personal',
    release: 'Release',
    idle: 'No chats running',
    running: (running: string | number | null | undefined) => `${running} ${running === 1 ? 'chat' : 'chats'} running`,
    waiting: (waiting: string | number | null | undefined) => `${waiting} waiting for your reply`,
    quitBusy: (running: string | number | null | undefined) =>
      `${running === 1 ? '1 chat is' : `${running} chats are`} running. Quitting will interrupt them.`,
    bySignal: (signal: string | number | null | undefined) => `stopped by signal ${signal}`,
    crashed: (how: string | number | null | undefined, logFile: string | number | null | undefined) =>
      `Console server ${how}. Log: ${logFile}`,
    exited: (code: number | null) => `exited (code ${code ?? 'none'})`,
  },
})
