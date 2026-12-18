import { DESKTOP_BRIDGE, type DesktopBridge, OPEN_CONNECTIONS } from '@dfs/contracts/desktop'
import { DESKTOP_UPLOADS_KEY } from '@dfs/contracts/uploads'
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { uploadsApi } from './client/upload-api.ts'
import { isInterruptionList, SERVICE_STOPPED } from './service-stop.ts'

const bridge: DesktopBridge = {
  openConnections: () => ipcRenderer.invoke(OPEN_CONNECTIONS),
  pathForFile: (file) => webUtils.getPathForFile(file),
}

contextBridge.exposeInMainWorld(DESKTOP_BRIDGE, bridge)
if (window.top === window) {
  contextBridge.exposeInMainWorld(DESKTOP_UPLOADS_KEY, uploadsApi(true))
  window.addEventListener(SERVICE_STOPPED, (event) => {
    if (event.target !== window || !(event instanceof CustomEvent) || !isInterruptionList(event.detail)) return
    ipcRenderer.send(SERVICE_STOPPED, event.detail)
  })
}
