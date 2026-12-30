import { bilingual } from '@dfs/contracts'

export const tailscaleCopy = bilingual({
  zh: {
    timeout: (value: string | number | null | undefined) => `tailscale ${value} 超时`,
    dir: (Path: string | number | null | undefined) => `目录 ${Path}`,
    text: '固定文本',
    unknownHandler: '未知的处理方式',
    tcp: (TCPForward: string | number | null | undefined) => `TCP 转发到 ${TCPForward}`,
    retry: '工作台会自动复查，也可在“地址和设备”中重试',
    notInstalled: (retry: string | number | null | undefined) =>
      `未安装 tailscale：安装 Tailscale 并登录，${retry}；仅在本机使用时可忽略`,
    notRunning: (retry: string | number | null | undefined) =>
      `Tailscale 未登录或未运行：执行 tailscale up 登录，${retry}`,
    noMagicDns: (adminDns: string | number | null | undefined, retry: string | number | null | undefined) =>
      `本机没有 MagicDNS 名称：执行 tailscale up，并在管理后台 ${adminDns} 开启 MagicDNS，${retry}`,
    noHttps: (adminDns: string | number | null | undefined, retry: string | number | null | undefined) =>
      `tailnet 未开启 HTTPS 证书：在管理后台 ${adminDns} 开启 HTTPS Certificates，${retry}`,
    noOperator: (retry: string | number | null | undefined) =>
      `没有权限配置 tailscale serve：执行一次 sudo tailscale set --operator=$USER，${retry}`,
    noPermission: (manual: string | number | null | undefined) =>
      `没有权限配置 tailscale serve：以管理员身份手动执行 ${manual} 查看原因`,
    portTaken: (port: number, target?: string) => `HTTPS 端口 ${port} 已被占用（${target}）。请选择其他端口。`,
    local: '本机监听或已登记',
    unchecked: '无法核实本机端口登记或监听状态，请检查后重试。',
    unconfirmed: '未确认新入口已生效，请检查 Tailscale Serve。',
    timedOut: (value: string | number | null | undefined, retry: string | number | null | undefined) =>
      `${value} 超时：执行 tailscale status 检查 Tailscale 是否正常，${retry}`,
    statusFailed: '读取 tailscale status 失败：执行 tailscale status --json 查看原因',
    serveStatusFailed: '无法确认转发配置：执行 tailscale serve status 查看原因',
    serveFailed: (value: string | number | null | undefined, manual: string | number | null | undefined) =>
      `tailscale serve 失败（退出码 ${value}）：手动执行 ${manual} 查看原因`,
    unknown: '未知',
  },
  en: {
    timeout: (value: string | number | null | undefined) => `tailscale ${value} timed out`,
    dir: (Path: string | number | null | undefined) => `Folder ${Path}`,
    text: 'Fixed text',
    unknownHandler: 'Unknown handler',
    tcp: (TCPForward: string | number | null | undefined) => `TCP forward to ${TCPForward}`,
    retry: 'then wait for the next check or retry in “Addresses & devices”',
    notInstalled: (retry: string | number | null | undefined) =>
      `tailscale is not installed. Install Tailscale and sign in, ${retry}. Ignorable if only using this machine`,
    notRunning: (retry: string | number | null | undefined) =>
      `Tailscale isn't signed in or running. Run tailscale up to sign in, ${retry}`,
    noMagicDns: (adminDns: string | number | null | undefined, retry: string | number | null | undefined) =>
      `This machine has no MagicDNS name. Run tailscale up and turn on MagicDNS at ${adminDns}, ${retry}`,
    noHttps: (adminDns: string | number | null | undefined, retry: string | number | null | undefined) =>
      `HTTPS certificates are off for the tailnet. Turn on HTTPS Certificates at ${adminDns}, ${retry}`,
    noOperator: (retry: string | number | null | undefined) =>
      `No permission to configure tailscale serve. Run sudo tailscale set --operator=$USER once, ${retry}`,
    noPermission: (manual: string | number | null | undefined) =>
      `No permission to configure tailscale serve. Run ${manual} as an administrator to see why`,
    portTaken: (port: number, target?: string) => `HTTPS port ${port} is in use (${target}). Choose another port.`,
    local: 'listening or reserved locally',
    unchecked: 'Could not verify local listeners or port reservations. Check them and retry.',
    unconfirmed: 'Could not verify the new address. Check Tailscale Serve.',
    timedOut: (value: string | number | null | undefined, retry: string | number | null | undefined) =>
      `${value} timed out. Run tailscale status to check Tailscale, ${retry}`,
    statusFailed: 'Failed to read tailscale status. Run tailscale status --json to see why',
    serveStatusFailed: 'Could not verify the serve config. Run tailscale serve status to check.',
    serveFailed: (value: string | number | null | undefined, manual: string | number | null | undefined) =>
      `tailscale serve failed (exit code ${value}). Run ${manual} by hand to see why`,
    unknown: 'unknown',
  },
})
