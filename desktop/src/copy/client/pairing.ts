import { bilingual } from '@dfs/contracts'

export const pairingCopy = bilingual({
  zh: {
    lan: '内网直连',
    local: '本机',
    needAddress: '填工作台的地址',
    badAddress: '地址的写法不对，例如 192.168.1.5:9010 或 https://desk.tailnet-name.ts.net',
    needScheme: '地址要以 http:// 或 https:// 开头',
    noCredentials: '地址里不能带用户名和密码',
    needLink: '粘贴"配对新设备"里的整条链接，形如 http://192.168.1.5:9010/pair#token=…',
    noToken: '这不是配对链接：链接里没有配对码',
    notFound: (host: string | number | null | undefined) =>
      `找不到 ${host}：检查地址拼写，或这台电脑有没有连上同一个网络`,
    plainHttp: '明文 HTTP 只能连内网或 tailnet 的地址（内网直连）；别的地址请用工作台的 Tailscale HTTPS 地址',
    hostReplied: (status: string | number | null | undefined) => `主机返回 ${status}`,
    notConsole: '这个地址上不是工作台',
    pairFailed: (status: string | number | null | undefined) => `配对失败：主机返回 ${status}`,
    noSession: '配对失败：未返回登录',
    refused: '连接被拒绝，请检查主机工作台是否在运行，以及“地址和设备”中这个地址是否可用',
    noHost: '找不到这个地址：检查地址拼写，或这台电脑有没有连上 tailnet',
    timeout: '连接超时：主机可能已关机、睡眠，或不在同一网络',
    unreachable: '网络不通：本机已断网，或与主机不在同一网络',
    reset: '连接中断，连不上主机',
    badCert: '主机的 HTTPS 证书无效：确认使用工作台的 Tailscale 地址',
    cantConnect: (reason: string | null) => `无法连接：${reason ?? '原因未知'}`,
  },
  en: {
    lan: 'LAN direct',
    local: 'This computer',
    needAddress: "Enter the console's address",
    badAddress: 'Invalid address, for example 192.168.1.5:9010 or https://desk.tailnet-name.ts.net',
    needScheme: 'The address must start with http:// or https://',
    noCredentials: "The address can't contain a username or password",
    needLink: 'Paste the whole link from "Pair new device", like http://192.168.1.5:9010/pair#token=…',
    noToken: "This isn't a pairing link: it has no pairing code",
    notFound: (host: string | number | null | undefined) =>
      `Can't find ${host}. Check the spelling, or whether this computer is on the same network`,
    plainHttp:
      "Plain HTTP only works with LAN or tailnet addresses (LAN direct). For other addresses use the console's Tailscale HTTPS address",
    hostReplied: (status: string | number | null | undefined) => `Host returned ${status}`,
    notConsole: "There's no console at this address",
    pairFailed: (status: string | number | null | undefined) => `Pairing failed: host returned ${status}`,
    noSession: "Pairing failed: host didn't return a session",
    refused:
      'Connection refused. Check that the host console is running and that this address is available in “Addresses & devices”.',
    noHost: 'Address not found. Check the spelling, or whether this computer is on the tailnet',
    timeout: 'Connection timed out: the host may be off, asleep, or on another network',
    unreachable: 'Network unreachable: this computer is offline, or not on the same network as the host',
    reset: "The connection dropped; can't reach the host",
    badCert: "The host's HTTPS certificate is invalid. Make sure to use the console's Tailscale address",
    cantConnect: (reason: string | null) => `Can't connect: ${reason ?? 'unknown reason'}`,
  },
})
