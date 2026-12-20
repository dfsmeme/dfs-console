import { bilingual } from '@dfs/contracts'

export const listenerCopy = bilingual({
  zh: {
    relistenFailed: (
      localHost: string | number | null | undefined,
      port: string | number | null | undefined,
      message: string | number | null | undefined,
    ) => `工作台重新监听 ${localHost}:${port} 失败：${message}`,
    portTaken: (port: string | number | null | undefined) => `端口 ${port} 在内网地址上已被别的程序占用`,
    notOn: (why: string | number | null | undefined) =>
      `内网直连失败（${why}），目前只在本机监听。解决后关闭再开启内网直连即可重试`,
  },
  en: {
    relistenFailed: (
      localHost: string | number | null | undefined,
      port: string | number | null | undefined,
      message: string | number | null | undefined,
    ) => `The console failed to listen on ${localHost}:${port} again: ${message}`,
    portTaken: (port: string | number | null | undefined) =>
      `Port ${port} is already in use on the LAN address by another program`,
    notOn: (why: string | number | null | undefined) =>
      `LAN direct failed (${why}). Listening on this computer only. Once resolved, turn LAN direct off and on to retry.`,
  },
})
