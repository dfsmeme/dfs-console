import { bilingual } from '@dfs/contracts'

export const launcherCopy = bilingual({
  zh: {
    title: 'DFS Console 服务',
    ok: '确定',
    yes: '更新',
    no: '取消',
    translocated: (path: string) => `程序在 macOS 的临时只读位置运行（${path}），运行文件已放到应用支持目录`,
    notInstalled: (prefix: string) => `${prefix} 下未找到安装记录，需重新运行安装程序`,
    portTaken: (port: number) => `端口 ${port} 已被其他程序占用，关闭占用程序后重试`,
    startFailed: (detail: string) => `工作台启动失败：\n${detail}`,
    notReady: '工作台在 1 分钟内未就绪。检查服务状态和日志，并将 state\\supervisor.log 发给负责人',
    noBrowser: (url: string) => `无法启动浏览器。手动打开以下地址：\n${url}`,
    trialConfirm: (detail: string) => `${detail}\n\n立即更新？`,
    trialDone: (detail: string) => `已更新：\n${detail}`,
    trialFailed: (detail: string) => `未更新：\n${detail}`,
  },
  en: {
    title: 'DFS Console Server',
    ok: 'OK',
    yes: 'Update',
    no: 'Cancel',
    translocated: (path: string) =>
      `macOS is running the app from a temporary read-only location (${path}); the program files were placed in Application Support`,
    notInstalled: (prefix: string) => `No install record under ${prefix}. Run the installer again`,
    portTaken: (port: number) => `Port ${port} is in use. Close the program using it and retry`,
    startFailed: (detail: string) => `The console did not start:\n${detail}`,
    notReady:
      'The console was not ready within a minute. Check the service status and logs, then send state\\supervisor.log to the owner',
    noBrowser: (url: string) => `Could not start the browser. Open this address manually:\n${url}`,
    trialConfirm: (detail: string) => `${detail}\n\nUpdate now?`,
    trialDone: (detail: string) => `Updated:\n${detail}`,
    trialFailed: (detail: string) => `Not updated:\n${detail}`,
  },
})
