import { bilingual } from '@dfs/contracts'

export const remoteThreadsCopy = bilingual({
  zh: {
    unknown: '没有这个远程项目，或者它的授权已经不在了',
    revoked: (machine: string) => `${machine} 已收回这个项目的授权，这个会话只能看，不能再发消息`,
    expired: (machine: string) => `${machine} 给这个项目的授权已到期，这个会话只能看；请在 ${machine} 上续期`,
    codexOnly: '远程项目暂时只支持 Codex',
    noCodex: '找不到 Codex 程序，开不了远程项目的会话',
    selfCheckFailed: (version: string | null, failures: string) =>
      `Codex${version ? ` ${version}` : ''} 没通过远程会话的自检，远程项目的会话先停用（本机会话照常）：${failures}`,
    separator: '；',
  },
  en: {
    unknown: 'No such remote project, or its grant is gone',
    revoked: (machine: string) =>
      `${machine} revoked access to this project; this session is read-only and can't send messages`,
    expired: (machine: string) =>
      `Access to this project from ${machine} has expired; this session is read-only. Renew it on ${machine}`,
    codexOnly: 'Remote projects only support Codex for now',
    noCodex: "Couldn't find the Codex program, so remote project sessions can't open",
    selfCheckFailed: (version: string | null, failures: string) =>
      `Codex${version ? ` ${version}` : ''} failed the remote session self-check, so remote project sessions are off (local sessions work as usual): ${failures}`,
    separator: '; ',
  },
})
