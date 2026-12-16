import { bilingual } from '@dfs/contracts'

export const updatesCopy = bilingual({
  zh: {
    desktopOnly: '只有桌面程序的发布版自己查新版本',
    manualOnly: '这个安装包不能自己换新版本，去发布页下载',
    notReady: '新版本还没下载好',
    badMode: '更新方式不对',
    noMaintenance: '这台主机没有凌晨维护：只有桌面程序当主机、AppImage 或 Windows 安装版才有',
    maintenanceNeedsAuto: '先把更新方式改成"自动下载并安装"，才能打开凌晨维护',
    badMaintenance: '凌晨维护的设置不对：开始时间是 0 到 23 的整点',
    hostOnly: '自动安装只能在主机上改：dfs-console update --auto on',
  },
  en: {
    desktopOnly: 'Only the desktop app release build checks for new versions itself',
    manualOnly: "This package can't update itself. Download it from the releases page",
    notReady: "The new version hasn't finished downloading",
    badMode: 'Unknown update mode',
    noMaintenance:
      'This host has no overnight maintenance. Only a desktop app host, AppImage or Windows installer, has it',
    maintenanceNeedsAuto:
      'Set the update mode to "Download and install automatically" before turning on overnight maintenance',
    badMaintenance: 'Bad overnight maintenance settings: the start time is a whole hour from 0 to 23',
    hostOnly: 'Automatic install can only be changed on the host: dfs-console update --auto on',
  },
})
