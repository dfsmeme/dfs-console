import { bilingual } from '@dfs/contracts'

export const tailnetCopy = bilingual({
  zh: {
    stillServed: (reason: string) =>
      `远程访问已关闭，但 443 的转发还没确认撤掉，tailnet 里的设备仍可能打开这台工作台：${reason}`,
    removeNotRunning: 'Tailscale 未登录或未运行，恢复后会自动撤掉',
    removeMissing: '找不到 tailscale 命令，找到后会自动撤掉',
    removeUnreadable: '读不出转发配置，没有改动，之后会自动再试；执行 tailscale serve status 查看原因',
    removeFailed: (command: string) => `撤销失败，之后会自动再试；执行 tailscale ${command} 查看原因`,
    removeEnvOff: 'DFS_CONSOLE_TAILSCALE=off 时不执行 tailscale，去掉这个环境变量后重启工作台会自动撤掉',
    envOff: 'DFS_CONSOLE_TAILSCALE=off：不执行 tailscale',
    failed: 'tailscale 失败：请确认已登录并在运行，然后重新开启',
    notPublished: '还没有发布到 tailnet：在设置里关闭再打开远程访问，或重启工作台',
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
