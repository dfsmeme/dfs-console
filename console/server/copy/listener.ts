import { bilingual } from '@dfs/contracts'

export const listenerCopy = bilingual({
  zh: {
    separator: '、',
    noLan: '这台电脑现在没有内网地址',
    lanAddresses: (where: string | number | null | undefined) =>
      `内网地址：${where}。只收内网和 tailnet 来的连接，只给桌面客户端用；在"已配对的设备"里配对新设备时带上这些地址`,
    relistenFailed: (
      localHost: string | number | null | undefined,
      port: string | number | null | undefined,
      message: string | number | null | undefined,
    ) => `工作台重新监听 ${localHost}:${port} 失败：${message}`,
    portTaken: (port: string | number | null | undefined) => `端口 ${port} 在内网地址上已被别的程序占用`,
    notOn: (why: string | number | null | undefined) => `内网直连没打开：${why}；现在只在本机监听`,
  },
  en: {
    separator: ', ',
    noLan: 'This computer has no LAN address right now',
    lanAddresses: (where: string | number | null | undefined) =>
      `LAN addresses: ${where}. Only connections from the LAN and tailnet are accepted, for desktop clients only. These addresses are included when you pair a new device in "Paired devices"`,
    relistenFailed: (
      localHost: string | number | null | undefined,
      port: string | number | null | undefined,
      message: string | number | null | undefined,
    ) => `The console failed to listen on ${localHost}:${port} again: ${message}`,
    portTaken: (port: string | number | null | undefined) =>
      `Port ${port} is already in use on the LAN address by another program`,
    notOn: (why: string | number | null | undefined) => `LAN direct is not on: ${why}. Listening on this machine only`,
  },
})
