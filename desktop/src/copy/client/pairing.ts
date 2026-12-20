import { bilingual } from '@dfs/contracts'

export const pairingCopy = bilingual({
  zh: {
    lan: '内网直连',
    local: '本机',
    needAddress: '输入工作台地址',
    badAddress: '地址格式无效，例如 192.168.1.5:9010 或 https://desk.tailnet-name.ts.net',
    needScheme: '地址需以 http:// 或 https:// 开头',
    noCredentials: '地址不能包含用户名或密码',
    needLink: '粘贴“配对新设备”中的完整链接，例如 http://192.168.1.5:9010/pair#token=…',
    noToken: '配对链接无效：缺少配对码',
    notFound: (host: string | number | null | undefined) =>
      `无法解析 ${host}：检查地址拼写，并确认本机与主机在同一网络`,
    plainHttp: '明文 HTTP 仅限内网或 tailnet 地址（内网直连）。其他网络需使用工作台的 Tailscale HTTPS 地址',
    hostReplied: (status: string | number | null | undefined) => `主机返回 ${status}`,
    notConsole: '该地址未运行工作台',
    pairFailed: (status: string | number | null | undefined) => `配对失败：主机返回 ${status}`,
    noSession: '配对失败：主机未返回登录信息',
    refused: '连接被拒绝。检查主机工作台是否正在运行，并在“地址和设备”中确认地址可用',
    noHost: '无法解析地址：检查地址拼写，并确认本机已连接到 tailnet',
    timeout: '连接超时：主机可能已关机、睡眠，或不在同一网络',
    unreachable: '网络不可达：本机已断网，或与主机不在同一网络',
    reset: '与主机的连接已中断',
    badCert: '主机的 HTTPS 证书无效：确认使用工作台的 Tailscale 地址',
    cantConnect: (reason: string | null) => `无法连接：${reason ?? '原因未知'}`,
  },
  en: {
    lan: 'LAN direct',
    local: 'This computer',
    needAddress: "Enter the console's address",
    badAddress: 'Invalid address. Example: 192.168.1.5:9010 or https://desk.tailnet-name.ts.net',
    needScheme: 'The address must start with http:// or https://',
    noCredentials: "The address can't contain a username or password",
    needLink: 'Paste the whole link from "Pair new device", like http://192.168.1.5:9010/pair#token=…',
    noToken: 'Invalid pairing link: missing pairing code',
    notFound: (host: string | number | null | undefined) =>
      `Can't find ${host}. Check the spelling, or whether this computer is on the same network`,
    plainHttp:
      "Plain HTTP only works with LAN or tailnet addresses (LAN direct). For other addresses use the console's Tailscale HTTPS address",
    hostReplied: (status: string | number | null | undefined) => `Host returned ${status}`,
    notConsole: "There's no console at this address",
    pairFailed: (status: string | number | null | undefined) => `Pairing failed: host returned ${status}`,
    noSession: "Pairing failed: host didn't return a session",
    refused:
      'Connection refused. Check that the host console is running and that this address is available in “Addresses & devices”',
    noHost: 'Address not found. Check the spelling, or whether this computer is on the tailnet',
    timeout: 'Connection timed out: the host may be off, asleep, or on another network',
    unreachable: 'Network unreachable: this computer is offline, or not on the same network as the host',
    reset: 'Connection to the host lost',
    badCert: "The host's HTTPS certificate is invalid. Make sure to use the console's Tailscale address",
    cantConnect: (reason: string | null) => `Can't connect: ${reason ?? 'unknown reason'}`,
  },
})
