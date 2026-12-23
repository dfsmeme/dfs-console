import { bilingual } from '@dfs/contracts'

export const pluginHostCopy = bilingual({
  zh: {
    startFailedRestart: '启动失败，请重启插件',
    unexpectedExit: '意外退出，可能被其他程序关闭',
    errorExit: '异常退出，原因见日志',
    killed: '被系统结束，可能是内存不足或被其他程序关闭',
    exitCode: (code: string | number | null | undefined) => `进程已退出，退出码 ${code}`,
    exitSignal: (signal: string | number | null | undefined) => `进程被信号 ${signal} 结束`,
    notProjectPlugin: '不是跟着项目的插件',
    remoteRendersOff: '远程项目无法出片：需要保持连接、具备出片权限且工作台版本兼容',
    notStarted: '未启动',
    noCommand: (command: string | number | null | undefined) => `找不到启动命令：${command}`,
    stopped: '插件已停止',
    exited: (name: string, exitReason: string) => `${name}${exitReason}`,
    startExit: (name: string | number | null | undefined, exitReason: string | number | null | undefined) =>
      `${name}启动时${exitReason}`,
    startFailed: (reason: string | number | null | undefined) => `插件启动失败：${reason}`,
    returned: (status: string | number | null | undefined) => `插件返回 ${status}`,
    noResponse: '超时未响应',
    storageNotSent: (reason: string | number | null | undefined) => `存储配置未送达插件：${reason}`,
    timeout: '超时',
    eventNotSent: (type: string | number | null | undefined, reason: string | number | null | undefined) =>
      `事件 ${type} 未送达插件：${reason}`,
    settingsNotSent: (reason: string | number | null | undefined) => `设置未送达插件：${reason}`,
  },
  en: {
    startFailedRestart: 'Failed to start. Restart the plugin',
    unexpectedExit: 'exited unexpectedly, possibly closed by another program',
    errorExit: 'exited with an error. See the log for the reason',
    killed: 'was ended by the system, possibly out of memory or closed by another program',
    exitCode: (code: string | number | null | undefined) => `Process exited with code ${code}`,
    exitSignal: (signal: string | number | null | undefined) => `Process ended by signal ${signal}`,
    notProjectPlugin: 'Not a project plugin',
    remoteRendersOff:
      'Remote rendering requires an active connection, render permission and compatible console versions',
    notStarted: 'Not started',
    noCommand: (command: string | number | null | undefined) => `Command not found: ${command}`,
    stopped: 'Plugin stopped',
    exited: (name: string, exitReason: string) => `${name} ${exitReason}`,
    startExit: (name: string | number | null | undefined, exitReason: string | number | null | undefined) =>
      `While starting, ${name} ${exitReason}`,
    startFailed: (reason: string | number | null | undefined) => `Plugin failed to start: ${reason}`,
    returned: (status: string | number | null | undefined) => `The plugin returned ${status}`,
    noResponse: 'Timed out without a response',
    storageNotSent: (reason: string | number | null | undefined) =>
      `The storage config didn't reach the plugin: ${reason}`,
    timeout: 'Timed out',
    eventNotSent: (type: string | number | null | undefined, reason: string | number | null | undefined) =>
      `Event ${type} didn't reach the plugin: ${reason}`,
    settingsNotSent: (reason: string | number | null | undefined) => `Settings didn't reach the plugin: ${reason}`,
  },
})
