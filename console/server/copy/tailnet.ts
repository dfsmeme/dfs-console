import { bilingual } from '@dfs/contracts'

export const tailnetCopy = bilingual({
  zh: {
    invalid: '请输入 1 到 65535 之间的整数。',
    changed: '端口设置已变化或正在应用，请重试。',
    pending: (port: number) => `尚未确认端口 ${port} 的转发已撤销，工作台将自动重试。`,
    stillServed: (reason: string, port: number) =>
      `远程访问已关闭，但尚未确认 ${port} 端口转发已撤销，tailnet 中的设备仍可能访问工作台：${reason}`,
    removeNotRunning: 'Tailscale 未登录或未运行，恢复后将自动撤销转发',
    removeMissing: '未找到 tailscale 命令，检测到后将自动撤销转发',
    removeUnreadable: '无法确认转发配置，稍后将自动重试。执行 tailscale serve status 查看原因',
    removeFailed: '撤销失败，稍后将自动重试。可执行 tailscale serve status 查看配置',
    removeEnvOff: 'DFS_CONSOLE_TAILSCALE=off 时不执行 tailscale，移除此环境变量并重启工作台后将自动撤销转发',
    envOff: 'DFS_CONSOLE_TAILSCALE=off：不执行 tailscale',
    failed: 'tailscale 失败：请确认已登录并在运行，然后重新开启',
    notPublished: '尚未发布到 tailnet，请在“地址和设备”中重试',
  },
  en: {
    invalid: 'Enter an integer from 1 to 65535.',
    changed: 'The port changed or is being updated. Try again.',
    pending: (port: number) => `Removal of the forward on port ${port} is unconfirmed. The console will retry.`,
    stillServed: (reason: string, port: number) =>
      `Remote access is off, but the forward on port ${port} isn't confirmed removed, so tailnet devices may still open this console. ${reason}`,
    removeNotRunning: "Tailscale isn't signed in or running. The forward is removed once it's back",
    removeMissing: "The tailscale command wasn't found. The forward is removed once it is",
    removeUnreadable:
      "Could not verify the serve config. It's retried automatically. Run tailscale serve status to see why",
    removeFailed: 'Removal failed and will retry automatically. Run tailscale serve status to check.',
    removeEnvOff:
      "tailscale isn't run while DFS_CONSOLE_TAILSCALE=off. Remove that environment variable and restart the console to remove the forward",
    envOff: 'DFS_CONSOLE_TAILSCALE=off: tailscale is not run',
    failed: "tailscale failed. Make sure it's signed in and running, then turn it on again",
    notPublished: 'Not published to the tailnet yet. Retry in “Addresses & devices”.',
  },
})
