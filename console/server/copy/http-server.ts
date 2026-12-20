import { bilingual } from '@dfs/contracts'

export const httpServerCopy = bilingual({
  zh: {
    engineBusy: '项目正在使用中，请等会话或写入结束后再换工程。',
    badOrigin: '请求来源无效：仅接受工作台页面发出的请求',
    needsPairing: '需要配对',
    badViewGrant: '视图授权无效或已过期，请重新打开视图',
    pluginNotRunning: '插件未运行',
    clientOnly: '这个地址是工作台的内网直连地址，只给桌面客户端用；在浏览器里请用 Tailscale 的地址',
    localOnly: '只接受本机的请求',
    noAgentTools: '没有给助手的工具',
  },
  en: {
    engineBusy: 'Wait for active turns and writes to finish before switching video projects.',
    badOrigin: 'Invalid request origin: only requests from console pages are accepted',
    needsPairing: 'Pairing required',
    badViewGrant: 'View authorization is invalid or expired. Open the view again',
    pluginNotRunning: 'Plugin is not running',
    clientOnly:
      "This is the console's LAN direct address, for desktop clients only. In a browser, use the Tailscale address",
    localOnly: 'Only requests from this machine are accepted',
    noAgentTools: 'No agent tools',
  },
})
