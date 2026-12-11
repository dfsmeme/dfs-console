import { bilingual } from '@dfs/contracts'

export const mainCopy = bilingual({
  zh: {
    shellPathFailed: (message: string | number | null | undefined) => `读登录 shell 的 PATH 失败：${message}`,
    starting: '工作台正在启动…',
    serverReady: (origin: string | number | null | undefined) => `工作台服务就绪：${origin}`,
    notOpened: (message: string | number | null | undefined) => `工作台启动失败：${message}\n\n托盘里可查更新、退出`,
    dataDirBusy: '数据目录正在被使用',
    serverStart: (
      edition: string | number | null | undefined,
      entry: string | number | null | undefined,
      port: string | number | null | undefined,
      dataDir: string | number | null | undefined,
    ) => `启动工作台服务（${edition}）：${entry}，端口 ${port}，数据目录 ${dataDir}`,
    serverExit: (code: string | number | null | undefined, signal: string | number | null | undefined) =>
      `工作台服务退出：code=${code} signal=${signal}`,
    restart: '重新启动',
    quit: '退出',
    shellExit: '桌面程序退出',
    toClientTitle: '改为客户端，连接别的电脑上的工作台？',
    toClientBody: '程序会重新打开，本机工作台服务停止、不再接受配对设备；项目、对话和设置都会保留，改回主机仍可用',
    toClient: '改为客户端',
    cancel: '取消',
    quitBody: '关闭窗口不会打断对话；退出会停止工作台服务',
    updateBusy: (running: string | number | null | undefined) => `有 ${running} 个对话正在进行，重启更新将中断它们`,
    updateBusyDetail: '等它们完成后更新，或现在重启',
    restartUpdate: '重启并更新',
    updateStopping: (version: string | number | null | undefined) => `更新到 ${version}：停掉工作台服务`,
    updateFailed: (message: string | number | null | undefined) => `更新失败：${message}`,
    noUpdate: '没有更新',
    updateSwapped: (target: string | number | null | undefined) => `换好新版本：${target}，重启`,
    updateInstalling: (installer: string | number | null | undefined) => `退出并静默安装：${installer}`,
    updateNotInstalled: (code: string | number | null | undefined) =>
      `新版本没装上（安装包退出码 ${code}），这是原来的版本，照常能用。可以稍后在托盘里再试，或去发布页下载安装包`,
    updateLog: (error: string | number | null | undefined) => `更新：${error}`,
    badFeed: (updateFeed: string | number | null | undefined) => `发布地址不能用：${updateFeed}`,
    openConsole: '打开工作台',
    editionPort: (edition: string | number | null | undefined, port: string | number | null | undefined) =>
      `${edition} · 端口 ${port}`,
    quitting: '正在退出…',
    tooltip: (
      APP_NAME: string | number | null | undefined,
      busy: string | number | null | undefined,
      value: string | number | null | undefined,
    ) => `${APP_NAME}：${busy}${value}`,
    firstOpen: '第一次打开，选这台电脑的角色',
    clientOpen: '桌面程序以客户端打开',
    modeChanged: (mode: string) => `这台电脑改为${mode}`,
  },
  en: {
    shellPathFailed: (message: string | number | null | undefined) =>
      `Couldn't read the login shell's PATH: ${message}`,
    starting: 'Console is starting…',
    serverReady: (origin: string | number | null | undefined) => `Console server ready: ${origin}`,
    notOpened: (message: string | number | null | undefined) =>
      `The console didn't open: ${message}\n\nUse the tray to check for updates or quit`,
    dataDirBusy: 'The data folder is in use',
    serverStart: (
      edition: string | number | null | undefined,
      entry: string | number | null | undefined,
      port: string | number | null | undefined,
      dataDir: string | number | null | undefined,
    ) => `Starting console server (${edition}): ${entry}, port ${port}, data folder ${dataDir}`,
    serverExit: (code: string | number | null | undefined, signal: string | number | null | undefined) =>
      `Console server exited: code=${code} signal=${signal}`,
    restart: 'Restart',
    quit: 'Quit',
    shellExit: 'Desktop app exited',
    toClientTitle: 'Switch to client and connect to a console on another computer?',
    toClientBody:
      'The app will reopen. The console server on this computer stops and paired devices can no longer connect. Projects, chats and settings stay here when switching back to host',
    toClient: 'Switch to client',
    cancel: 'Cancel',
    quitBody: "Closing the window doesn't interrupt chats. Quitting stops the console server",
    updateBusy: (running: string | number | null | undefined) =>
      `${running === 1 ? '1 chat is' : `${running} chats are`} running. Restarting to update will interrupt them`,
    updateBusyDetail: 'Wait for them to finish, or restart now',
    restartUpdate: 'Restart and update',
    updateStopping: (version: string | number | null | undefined) =>
      `Updating to ${version}: stopping the console server`,
    updateFailed: (message: string | number | null | undefined) => `Update failed: ${message}`,
    noUpdate: 'No update',
    updateSwapped: (target: string | number | null | undefined) => `New version installed: ${target}, restarting`,
    updateInstalling: (installer: string | number | null | undefined) => `Quitting to install silently: ${installer}`,
    updateNotInstalled: (code: string | number | null | undefined) =>
      `The new version wasn't installed (installer exit code ${code}). This is the previous version and works as before. Try again later from the tray, or download the installer from the release page`,
    updateLog: (error: string | number | null | undefined) => `Update: ${error}`,
    badFeed: (updateFeed: string | number | null | undefined) => `Unusable release address: ${updateFeed}`,
    openConsole: 'Open console',
    editionPort: (edition: string | number | null | undefined, port: string | number | null | undefined) =>
      `${edition} · port ${port}`,
    quitting: 'Quitting…',
    tooltip: (
      APP_NAME: string | number | null | undefined,
      busy: string | number | null | undefined,
      value: string | number | null | undefined,
    ) => `${APP_NAME}: ${busy}${value}`,
    firstOpen: "First launch, choosing this computer's role",
    clientOpen: 'Desktop app opened as client',
    modeChanged: (mode: string) => `This computer is now the ${mode.toLowerCase()}`,
  },
})
