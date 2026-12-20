import { bilingual } from '@dfs/contracts'

export const remoteThreadsCopy = bilingual({
  zh: {
    unknown: '远程项目不存在或授权已失效',
    revoked: (machine: string) => `${machine} 已收回项目授权，会话只读，无法发送消息`,
    expired: (machine: string) => `${machine} 的项目授权已到期，会话只读。需在 ${machine} 上续期`,
    codexOnly: '远程项目暂时只支持 Codex',
    noCodex: '未找到 Codex 程序，无法启动远程项目会话',
    selfCheckFailed: (version: string | null, failures: string) =>
      `Codex${version ? ` ${version}` : ''} 未通过远程会话自检，已停用远程项目会话（本机会话不受影响）：${failures}`,
    separator: '；',
  },
  en: {
    unknown: 'Remote project not found or access no longer valid',
    revoked: (machine: string) =>
      `${machine} revoked access to this project; this chat is read-only and cannot send messages`,
    expired: (machine: string) =>
      `Access to this project from ${machine} has expired; this chat is read-only. Renew access on ${machine}`,
    codexOnly: 'Remote projects only support Codex for now',
    noCodex: 'Codex not found. Remote project chats are unavailable',
    selfCheckFailed: (version: string | null, failures: string) =>
      `Codex${version ? ` ${version}` : ''} failed the remote chat self-check. Remote project chats are disabled. Local chats are unaffected: ${failures}`,
    separator: '; ',
  },
})
