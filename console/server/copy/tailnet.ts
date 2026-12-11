import { bilingual } from '@dfs/contracts'

export const tailnetCopy = bilingual({
  zh: {
    unserveFailed: (value: string | number | null | undefined) =>
      `撤销 tailscale serve 失败：请手动执行 tailscale ${value} 查看原因`,
    envOff: 'DFS_CONSOLE_TAILSCALE=off：不执行 tailscale',
    failed: 'tailscale 失败：请确认已登录并在运行，然后重新开启',
    notPublished: '还没有发布到 tailnet：在设置里关闭再打开远程访问，或重启工作台',
  },
  en: {
    unserveFailed: (value: string | number | null | undefined) =>
      `Undoing tailscale serve failed. Run tailscale ${value} by hand to see why`,
    envOff: 'DFS_CONSOLE_TAILSCALE=off: tailscale is not run',
    failed: "tailscale failed. Make sure it's signed in and running, then turn it on again",
    notPublished: 'Not published to the tailnet yet. Turn remote access off and on in Settings, or restart the console',
  },
})
