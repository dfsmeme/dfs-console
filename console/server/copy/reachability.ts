import { bilingual } from '@dfs/contracts'

export const reachabilityCopy = bilingual({
  zh: {
    header: '访问地址：',
    kinds: {
      local: '本机',
      tailnet: 'Tailscale',
      'tailnet-direct': 'Tailscale 直连',
      lan: '内网直连',
    },
    audiences: {
      'this-computer': '只在这台电脑上用',
      browser: '手机和别的电脑的浏览器用',
      'desktop-client': '只给桌面客户端用',
    },
    states: { ok: '能用', off: '关着', busy: '配置中', problem: '有问题' },
    unknownUrl: '（地址未知）',
    identity: (tailnet: string | number | null | undefined, machine: string | number | null | undefined) =>
      `  tailnet：${tailnet}，这台机器：${machine}`,
    remoteOff: '远程访问关着：打开后手机和别的电脑经 Tailscale HTTPS 连这台工作台',
    remoteEnvOff: '远程访问关着：DFS_CONSOLE_TAILSCALE=off，去掉这个环境变量后重启工作台',
    remoteConfiguring: '正在配置 tailscale serve…',
    remoteRemoving: '正在撤销 tailscale serve…',
    lanOff: '内网直连关着：打开后同一网络的桌面客户端能连',
    tailnetDirectOff: '内网直连关着：打开后 tailnet 里的桌面客户端能直连这个地址',
    noLan: '这台电脑现在没有内网地址：连上 Wi-Fi 或网线后会出现',
  },
  en: {
    header: 'Console addresses:',
    kinds: {
      local: 'This computer',
      tailnet: 'Tailscale',
      'tailnet-direct': 'Tailscale direct',
      lan: 'LAN direct',
    },
    audiences: {
      'this-computer': 'Only on this computer',
      browser: 'Browsers on phones and other computers',
      'desktop-client': 'Desktop clients only',
    },
    states: { ok: 'Available', off: 'Off', busy: 'Setting up', problem: 'Problem' },
    unknownUrl: '(address unknown)',
    identity: (tailnet: string | number | null | undefined, machine: string | number | null | undefined) =>
      `  tailnet: ${tailnet}, this machine: ${machine}`,
    remoteOff:
      'Remote access is off. Turn it on so phones and other computers can reach this console over Tailscale HTTPS',
    remoteEnvOff:
      'Remote access is off: DFS_CONSOLE_TAILSCALE=off. Remove that environment variable and restart the console',
    remoteConfiguring: 'Setting up tailscale serve…',
    remoteRemoving: 'Undoing tailscale serve…',
    lanOff: 'LAN direct is off. Turn it on so desktop clients on the same network can connect',
    tailnetDirectOff: 'LAN direct is off. Turn it on so desktop clients in the tailnet can connect to this address',
    noLan: 'This computer has no LAN address right now. One appears once Wi-Fi or Ethernet is connected',
  },
})
