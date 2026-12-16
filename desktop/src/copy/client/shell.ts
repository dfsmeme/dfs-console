import { bilingual } from '@dfs/contracts'

export const shellCopy = bilingual({
  zh: {
    cleanupFailed: (name: string | number | null | undefined, message: string | number | null | undefined) =>
      `删不掉删除了的连接留下的数据 ${name}：${message}`,
    windowTitle: (appName: string | number | null | undefined, name: string | number | null | undefined) =>
      `${appName}：${name}`,
    sessionExpired: (id: string | number | null | undefined) => `连接 ${id} 的登录已失效（被主机撤销或过期）`,
    revokedOrExpired: '主机已撤销本机配对，或登录已过期',
    cantReach: (id: string | number | null | undefined, error: string | number | null | undefined) =>
      `连不上 ${id}：${error}`,
    needCode: '填主机"配对新设备"里的配对码',
    noEncryption: '本机无法加密保存登录：系统钥匙串不可用或尚未解锁',
    paired: (origin: string | number | null | undefined) => `配对了 ${origin}`,
    reopenHint: '已配对，重启客户端让这个内网地址启用通知、剪贴板功能',
    needName: '名字不能是空的',
    gone: '这条连接已删除',
    unreadable: '本机登录读取失败',
    removedRevoked: (name: string | number | null | undefined) => `已删除「${name}」，主机已同步撤销`,
    removedLocal: (name: string | number | null | undefined, error: string | number | null | undefined) =>
      `已删除「${name}」的本机记录；主机撤销失败（${error}），到主机"设置 › 地址和设备"手动撤销"桌面客户端"`,
    toHostTitle: '改为在这台电脑上运行工作台？',
    toHostBody: '程序会重新打开并在本机启动工作台，已保存的连接会保留，改回客户端仍可用',
    toHost: '改为主机',
    cancel: '取消',
    ownPagesOnly: '只接受客户端自己的页面',
    needLinkOrCode: '填配对链接，或地址和配对码',
    badParams: '参数不对',
    connection: '连接',
    connections: '连接列表',
    reconnect: '重新连接',
    quit: '退出',
    view: '视图',
    reload: '重新载入',
    actualSize: '实际大小',
    zoomIn: '放大',
    zoomOut: '缩小',
    fullScreen: '全屏',
    openWindow: '打开窗口',
    removedLog: (origin: string, revoked: boolean) => `删掉连接 ${origin}：${revoked ? '主机已撤销' : '只删了本机'}`,
    reconnected: (id: string | number | null | undefined) => `重新连上 ${id}`,
    leaveTitle: '离开这个页面？',
    leaveBody: '页面上可能有还没保存或没传完的内容。',
    leave: '离开',
    stay: '留下',
    localUpdates: '本机更新…',
    localUpdate: (label: string | number | null | undefined) => `本机：${label}`,
  },
  en: {
    cleanupFailed: (name: string | number | null | undefined, message: string | number | null | undefined) =>
      `Couldn't delete data left by removed connection ${name}: ${message}`,
    windowTitle: (appName: string | number | null | undefined, name: string | number | null | undefined) =>
      `${appName}: ${name}`,
    sessionExpired: (id: string | number | null | undefined) =>
      `Session for ${id} is no longer valid (revoked by the host or expired)`,
    revokedOrExpired: "The host revoked this computer's pairing, or the session expired",
    cantReach: (id: string | number | null | undefined, error: string | number | null | undefined) =>
      `Can't reach ${id}: ${error}`,
    needCode: 'Enter the pairing code from the host\'s "Pair new device"',
    noEncryption:
      "Can't save the session encrypted on this computer: the system keyring is unavailable or waiting to be unlocked",
    paired: (origin: string | number | null | undefined) => `Paired ${origin}`,
    reopenHint:
      'Paired. Reopen the client once so this LAN address can use notifications, clipboard and similar features',
    needName: "Name can't be empty",
    gone: 'This connection was already deleted',
    unreadable: "Can't read the session saved on this computer",
    removedRevoked: (name: string | number | null | undefined) =>
      `Removed "${name}". The host revoked this computer too`,
    removedLocal: (name: string | number | null | undefined, error: string | number | null | undefined) =>
      `Removed the local record of "${name}". The host didn't revoke it (${error}); revoke "Desktop client" in the host's Settings › Addresses & devices`,
    toHostTitle: 'Run the console on this computer?',
    toHostBody:
      'The app will reopen and start the console on this computer. Saved connections stay when switching back to client',
    toHost: 'Switch to host',
    cancel: 'Cancel',
    ownPagesOnly: "Only the client's own pages are accepted",
    needLinkOrCode: 'Enter a pairing link, or an address and pairing code',
    badParams: 'Invalid parameters',
    connection: 'Connection',
    connections: 'Connections',
    reconnect: 'Reconnect',
    quit: 'Quit',
    view: 'View',
    reload: 'Reload',
    actualSize: 'Actual size',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    fullScreen: 'Full screen',
    openWindow: 'Open window',
    removedLog: (origin: string, revoked: boolean) =>
      `Removed connection ${origin}: ${revoked ? 'host revoked' : 'local only'}`,
    reconnected: (id: string | number | null | undefined) => `Reconnected to ${id}`,
    leaveTitle: 'Leave this page?',
    leaveBody: 'The page may have unsaved changes or unfinished uploads.',
    leave: 'Leave',
    stay: 'Stay',
    localUpdates: 'Updates for this computer…',
    localUpdate: (label: string | number | null | undefined) => `This computer: ${label}`,
  },
})
