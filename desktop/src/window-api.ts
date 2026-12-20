import { ASK_NOTIFY, type DesktopWindowApi, OPEN_NOTIFY_SETTINGS, SHOW_WINDOW } from '@dfs/contracts/desktop'
import { ipcRenderer } from 'electron'

async function invokeByUser(channel: string) {
  if (!navigator.userActivation.isActive) throw new Error('User action required')
  await ipcRenderer.invoke(channel)
}

export function windowApi(platform: string = process.platform): DesktopWindowApi {
  const show = () => invokeByUser(SHOW_WINDOW)
  if (platform !== 'darwin') return { show }
  return {
    show,
    askNotify: (byHand) => ipcRenderer.invoke(ASK_NOTIFY, byHand),
    openNotifySettings: () => invokeByUser(OPEN_NOTIFY_SETTINGS),
  }
}
