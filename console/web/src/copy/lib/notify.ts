import { bilingual } from '@dfs/contracts'

export const notifyCopy = bilingual({
  zh: {
    denied: '浏览器已拒绝通知：点地址栏左侧的网站信息图标，把"通知"改为"允许"，再打开此开关',
    dismissed: '没有允许通知：再打开一次此开关，在浏览器的询问里选"允许"',
    needsHttps: (origin: string | number | null | undefined) =>
      `系统通知要用 https 或 localhost 打开工作台，当前是 ${origin}（局域网 IP 的 http 不行）`,
    unsupported: '此浏览器不支持网页通知（iPhone 上要先用 Safari 的"添加到主屏幕"装成应用）',
    swFailed: (message: string | number | null | undefined) => `通知服务注册失败：${message}`,
    saveFailed: '保存失败：浏览器禁止存储',
  },
  en: {
    denied:
      'The browser blocked notifications. Click the site info icon left of the address bar, set "Notifications" to "Allow", then turn this on again',
    dismissed: 'Notifications weren\'t allowed. Turn this on again and choose "Allow" when the browser asks',
    needsHttps: (origin: string | number | null | undefined) =>
      `System notifications need the console opened over https or localhost. This page is ${origin} (http on a LAN IP doesn't work)`,
    unsupported:
      "This browser doesn't support web notifications (on iPhone, first add the console to the Home Screen from Safari)",
    swFailed: (message: string | number | null | undefined) => `Couldn't register the notification service: ${message}`,
    saveFailed: "Couldn't save: the browser blocked storage",
  },
})
