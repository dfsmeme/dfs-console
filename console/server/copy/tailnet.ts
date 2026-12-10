import { bilingual } from '@dfs/contracts'

export const tailnetCopy = bilingual({
  zh: {
    off: 'tailnet：远程访问关着（设置页或 DFS_CONSOLE_TAILSCALE=off），没有配置 tailscale serve。',
    unserveFailed: (value: string | number | null | undefined) =>
      `撤销 tailscale serve 失败：请手动执行 tailscale ${value} 查看原因`,
    envOff: 'DFS_CONSOLE_TAILSCALE=off：不执行 tailscale',
    failed: 'tailscale 出错：请确认已登录并在运行，然后重新开启',
    configuring: '正在配置 tailscale serve…',
    removing: '正在撤销 tailscale serve…',
    address: '地址',
  },
  en: {
    off: "tailnet: remote access is off (in Settings or DFS_CONSOLE_TAILSCALE=off), so tailscale serve isn't configured.",
    unserveFailed: (value: string | number | null | undefined) =>
      `Undoing tailscale serve failed. Run tailscale ${value} by hand to see why`,
    envOff: 'DFS_CONSOLE_TAILSCALE=off: tailscale is not run',
    failed: "tailscale failed. Make sure it's signed in and running, then turn it on again",
    configuring: 'Setting up tailscale serve…',
    removing: 'Undoing tailscale serve…',
    address: 'Address',
  },
})
