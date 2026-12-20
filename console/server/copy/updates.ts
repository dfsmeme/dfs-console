import { bilingual } from '@dfs/contracts'

export const updatesCopy = bilingual({
  zh: {
    desktopOnly: '只有发布版桌面程序支持自动检查更新',
    manualOnly: '此安装包不支持自动更新，需从发布页下载',
    notReady: '新版本尚未下载完成',
    badMode: '更新方式无效',
    noMaintenance: '此主机不支持凌晨维护。仅使用 AppImage 或 Windows 安装版桌面程序作为主机时可用',
    maintenanceNeedsAuto: '开启凌晨维护前需将更新方式设为“自动下载并安装”',
    badMaintenance: '凌晨维护设置无效：开始时间需为 0 到 23 时的整点',
    hostOnly: '自动安装只能在主机上改：dfs-console update --auto on',
  },
  en: {
    desktopOnly: 'Only the release build of the desktop app checks for updates automatically',
    manualOnly: "This package can't update itself. Download it from the releases page",
    notReady: "The new version hasn't finished downloading",
    badMode: 'Unknown update mode',
    noMaintenance: 'Overnight maintenance requires a desktop host running the AppImage or Windows installer version',
    maintenanceNeedsAuto:
      'Set the update mode to "Download and install automatically" before turning on overnight maintenance',
    badMaintenance: 'Invalid overnight maintenance settings. Choose a whole hour from 0 to 23',
    hostOnly: 'Automatic install can only be changed on the host: dfs-console update --auto on',
  },
})
