import { bilingual } from '@dfs/contracts'

export const tailnetCopy = bilingual({
  zh: {
    stillServed: (reason: string) =>
      `远程访问已关闭，但尚未确认 443 端口转发已撤销，tailnet 中的设备仍可能访问工作台：${reason}`,
    removeNotRunning: 'Tailscale 未登录或未运行，恢复后将自动撤销转发',
    removeMissing: '未找到 tailscale 命令，检测到后将自动撤销转发',
    removeUnreadable: '无法读取转发配置，未做更改，稍后将自动重试。执行 tailscale serve status 查看原因',
    removeFailed: (command: string) => `撤销失败，稍后将自动重试。执行 tailscale ${command} 查看原因`,
    removeEnvOff: 'DFS_CONSOLE_TAILSCALE=off 时不执行 tailscale，移除此环境变量并重启工作台后将自动撤销转发',
    envOff: 'DFS_CONSOLE_TAILSCALE=off：不执行 tailscale',
    failed: 'tailscale 失败：请确认已登录并在运行，然后重新开启',
    notPublished: '尚未发布到 tailnet：在设置中关闭并重新开启远程访问，或重启工作台',
  },
  en: {
    stillServed: (reason: string) =>
      `Remote access is off, but the forward on port 443 isn't confirmed removed, so tailnet devices may still open this console. ${reason}`,
    removeNotRunning: "Tailscale isn't signed in or running. The forward is removed once it's back",
    removeMissing: "The tailscale command wasn't found. The forward is removed once it is",
    removeUnreadable:
      "The serve config couldn't be read, so nothing was changed. It's retried automatically. Run tailscale serve status to see why",
    removeFailed: (command: string) =>
      `Removing it failed and is retried automatically. Run tailscale ${command} to see why`,
    removeEnvOff:
      "tailscale isn't run while DFS_CONSOLE_TAILSCALE=off. Remove that environment variable and restart the console to remove the forward",
    envOff: 'DFS_CONSOLE_TAILSCALE=off: tailscale is not run',
    failed: "tailscale failed. Make sure it's signed in and running, then turn it on again",
    notPublished: 'Not published to the tailnet yet. Turn remote access off and on in Settings, or restart the console',
  },
})
