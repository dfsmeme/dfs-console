import { bilingual } from '@dfs/contracts'

export const shellCopy = bilingual({
  zh: {
    cleanupFailed: (name: string | number | null | undefined, message: string | number | null | undefined) =>
      `删不掉删除了的连接留下的数据 ${name}：${message}`,
    sessionExpired: (id: string | number | null | undefined) => `连接 ${id} 的登录已失效（被主机撤销或过期）`,
    cantReach: (id: string | number | null | undefined, error: string | number | null | undefined) =>
      `连不上 ${id}：${error}`,
    needCode: '输入主机“配对新设备”中的配对码',
    noEncryption: '系统钥匙串不可用或尚未解锁，无法加密保存登录凭据',
    paired: (origin: string | number | null | undefined) => `配对了 ${origin}`,
    reopenHint: '已配对。重启客户端后，此内网地址可使用通知和剪贴板',
    needName: '名称不能为空',
    gone: '这条连接已删除',
    removedRevoked: (name: string | number | null | undefined) => `已删除「${name}」，主机已同步撤销`,
    removedLocal: (name: string | number | null | undefined, error: string | number | null | undefined) =>
      `已删除「${name}」的本机记录；主机撤销失败（${error}），到主机"设置 › 地址和设备"手动撤销"桌面客户端"`,
    ownPagesOnly: '只接受客户端自己的页面',
    needLinkOrCode: '输入配对链接，或输入地址和配对码',
    badParams: '参数无效',
    connection: '连接',
    connections: '连接列表',
    reconnect: '重新连接',
    view: '视图',
    reload: '重新载入',
    actualSize: '实际大小',
    zoomIn: '放大',
    zoomOut: '缩小',
    fullScreen: '全屏',
    removedLog: (origin: string, revoked: boolean) => `删掉连接 ${origin}：${revoked ? '主机已撤销' : '只删了本机'}`,
    reconnected: (id: string | number | null | undefined) => `重新连上 ${id}`,
    localUpdates: '本机更新…',
  },
  en: {
    cleanupFailed: (name: string | number | null | undefined, message: string | number | null | undefined) =>
      `Couldn't delete data left by removed connection ${name}: ${message}`,
    sessionExpired: (id: string | number | null | undefined) =>
      `Session for ${id} is no longer valid (revoked by the host or expired)`,
    cantReach: (id: string | number | null | undefined, error: string | number | null | undefined) =>
      `Can't reach ${id}: ${error}`,
    needCode: 'Enter the pairing code from the host\'s "Pair new device"',
    noEncryption: "Can't encrypt sign-in credentials on this computer. The system keyring is unavailable or locked",
    paired: (origin: string | number | null | undefined) => `Paired ${origin}`,
    reopenHint: 'Paired. Restart the client to enable notifications and clipboard access for this LAN address',
    needName: "Name can't be empty",
    gone: 'This connection was already deleted',
    removedRevoked: (name: string | number | null | undefined) =>
      `Removed "${name}". The host revoked this computer too`,
    removedLocal: (name: string | number | null | undefined, error: string | number | null | undefined) =>
      `Removed the local record of "${name}". The host didn't revoke it (${error}); revoke "Desktop client" in the host's Settings › Addresses & devices`,
    ownPagesOnly: "Only the client's own pages are accepted",
    needLinkOrCode: 'Enter a pairing link, or an address and pairing code',
    badParams: 'Invalid parameters',
    connection: 'Connection',
    connections: 'Connections',
    reconnect: 'Reconnect',
    view: 'View',
    reload: 'Reload',
    actualSize: 'Actual size',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    fullScreen: 'Full screen',
    removedLog: (origin: string, revoked: boolean) =>
      `Removed connection ${origin}: ${revoked ? 'host revoked' : 'local only'}`,
    reconnected: (id: string | number | null | undefined) => `Reconnected to ${id}`,
    localUpdates: 'Updates for this computer…',
  },
})
