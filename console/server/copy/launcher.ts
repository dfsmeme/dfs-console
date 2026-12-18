import { bilingual } from '@dfs/contracts'

export const launcherCopy = bilingual({
  zh: {
    title: 'DFS Console 服务',
    ok: '好',
    yes: '换',
    no: '不换',
    translocated: (path: string) => `程序在 macOS 的临时只读位置运行（${path}），运行文件已放到应用支持目录`,
    notInstalled: (prefix: string) => `${prefix} 下没有安装记录，重新运行一次安装程序`,
    portTaken: (port: number) => `端口 ${port} 被别的程序占着，关掉它再点一次`,
    startFailed: (detail: string) => `工作台没起来：\n${detail}`,
    notReady: '一分钟内没等到工作台就绪。请核对服务状态和日志，把 state\\supervisor.log 发给负责人',
    noBrowser: (url: string) => `没打开浏览器，自己在浏览器里打开：\n${url}`,
    trialConfirm: (detail: string) => `${detail}\n\n要换吗？`,
    trialDone: (detail: string) => `换好了：\n${detail}`,
    trialFailed: (detail: string) => `没换：\n${detail}`,
  },
  en: {
    title: 'DFS Console Server',
    ok: 'OK',
    yes: 'Update',
    no: 'Cancel',
    translocated: (path: string) =>
      `macOS is running the app from a temporary read-only location (${path}); the program files were placed in Application Support`,
    notInstalled: (prefix: string) => `No install record under ${prefix}. Run the installer again.`,
    portTaken: (port: number) => `Port ${port} is used by another program. Close it and click again.`,
    startFailed: (detail: string) => `The console did not start:\n${detail}`,
    notReady:
      'The console did not respond within a minute. Check the service status and send state\\supervisor.log to the owner.',
    noBrowser: (url: string) => `Could not open a browser. Open this in your browser:\n${url}`,
    trialConfirm: (detail: string) => `${detail}\n\nUpdate now?`,
    trialDone: (detail: string) => `Updated:\n${detail}`,
    trialFailed: (detail: string) => `Not updated:\n${detail}`,
  },
})
