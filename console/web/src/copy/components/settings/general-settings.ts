import { bilingual } from '@dfs/contracts'

export const generalSettingsCopy = bilingual({
  zh: {
    theme: '主题',
    previewPrefix: '此标签页按地址中的 theme=',
    previewSuffix: '显示',
    saveFailed: '保存失败：浏览器禁止存储，关闭页面后失效',
    defaultOption: (label: string | number | null | undefined) => `${label}（默认）`,
    notify: '助手等待回应或完成时发系统通知',
    notifyDesc: '只在这台设备的浏览器里生效；工作台的标签页在后台时才发，点通知回到那个对话',
    role: '这台电脑的角色',
    roleDesc:
      '现在这台电脑运行工作台（主机）。改成客户端后不再在这里运行工作台，只连别的电脑上的工作台；这里的数据都留着，随时能改回来',
    confirmShown: '已在这台电脑的桌面程序里弹出确认',
    toClient: '改为客户端',
    appearance: '外观',
    notifications: '通知',
    agents: '助手',
    newProjects: '新建项目',
    connection: '连接',
  },
  en: {
    theme: 'Theme',
    previewPrefix: 'This tab follows theme=',
    previewSuffix: 'from the address',
    saveFailed: "Couldn't save: the browser blocked storage. It resets when the page closes",
    defaultOption: (label: string | number | null | undefined) => `${label} (default)`,
    notify: 'Notify me when the agent is waiting or done',
    notifyDesc:
      "Only for this device's browser. Sent while the console tab is in the background; click it to return to that chat",
    role: "This computer's role",
    roleDesc:
      'This computer runs the console (host). As a client it stops running the console here and connects to a console on another computer. Data here is kept, and you can switch back anytime',
    confirmShown: "Confirmation opened in this computer's desktop app",
    toClient: 'Switch to client',
    appearance: 'Appearance',
    notifications: 'Notifications',
    agents: 'Agents',
    newProjects: 'New projects',
    connection: 'Connection',
  },
})
