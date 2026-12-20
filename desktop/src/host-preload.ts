import { DESKTOP_BRIDGE, DESKTOP_WINDOW_KEY, type DesktopBridge, OPEN_CONNECTIONS } from '@dfs/contracts/desktop'
import { DESKTOP_UPLOADS_KEY } from '@dfs/contracts/uploads'
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { uploadsApi } from './client/upload-api.ts'
import { isInterruptionList, SERVICE_STOPPED } from './service-stop.ts'
import { windowApi } from './window-api.ts'

const bridge: DesktopBridge = {
  openConnections: () => ipcRenderer.invoke(OPEN_CONNECTIONS),
  pathForFile: (file) => webUtils.getPathForFile(file),
}

contextBridge.exposeInMainWorld(DESKTOP_BRIDGE, bridge)
if (window.top === window) {
  contextBridge.exposeInMainWorld(DESKTOP_UPLOADS_KEY, uploadsApi(true))
  contextBridge.exposeInMainWorld(DESKTOP_WINDOW_KEY, windowApi())
  window.addEventListener(SERVICE_STOPPED, (event) => {
    if (event.target !== window || !(event instanceof CustomEvent) || !isInterruptionList(event.detail)) return
    ipcRenderer.send(SERVICE_STOPPED, event.detail)
  })
}

if (location.protocol === 'data:')
  ipcRenderer.on('dfs-migration', (_event, status) => {
    const section = document.querySelector('section')
    const message = document.querySelector('p')
    const label = document.querySelector('strong')
    const detail = document.querySelector('small')
    const bar = document.querySelector('progress')
    if (!section || !message || !label || !detail || !bar) return
    message.hidden = true
    section.hidden = false
    label.textContent = status.title
    detail.textContent = status.retry || status.detail
    bar.setAttribute('aria-label', status.title)
    bar.style.display = status.retry ? 'none' : 'block'
    if (status.total) {
      bar.max = status.total
      bar.value = status.done
    } else bar.removeAttribute('value')
  })
