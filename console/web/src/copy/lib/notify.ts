import { bilingual } from '@dfs/contracts'

export const notifyCopy = bilingual({
  zh: {
    denied:
      '无法发送通知：浏览器已拒绝通知权限。请在地址栏左侧的网站信息中将“通知”设为“允许”。没有地址栏时，可在浏览器设置中修改网站权限',
    needsPermission: '尚未生效：需在浏览器中允许通知',
    undelivered: '上一条通知未显示，请在系统设置中检查此应用的通知权限',
    needsHttps: (origin: string | number | null | undefined) =>
      `系统通知需要通过 HTTPS 或 localhost 打开工作台，当前地址为 ${origin}（不支持通过 HTTP 访问局域网 IP）`,
    unsupported: '此浏览器不支持网页通知（在 iPhone 上需先通过 Safari 的“添加到主屏幕”安装应用）',
    swFailed: (message: string | number | null | undefined) => `通知服务注册失败：${message}`,
    saveFailed: '保存失败：浏览器禁止存储',
  },
  en: {
    denied:
      'Notifications blocked. Set Notifications to Allow in the site information menu on the left of the address bar. If there’s no address bar, use site permissions in browser settings',
    needsPermission: 'Not active yet: allow notifications in the browser',
    undelivered: 'The last notification wasn’t shown. Check notification permissions for this app in system settings',
    needsHttps: (origin: string | number | null | undefined) =>
      `Notifications require HTTPS or localhost. Current address: ${origin}. HTTP on a LAN IP isn’t supported`,
    unsupported:
      "This browser doesn't support web notifications (on iPhone, first add the console to the Home Screen from Safari)",
    swFailed: (message: string | number | null | undefined) => `Couldn't register the notification service: ${message}`,
    saveFailed: "Couldn't save: the browser blocked storage",
  },
})
