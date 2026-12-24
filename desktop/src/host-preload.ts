import {
  CODEX_PLUGIN,
  DESKTOP_BRIDGE,
  DESKTOP_WINDOW_KEY,
  type DesktopBridge,
  INSTALL_TOOL,
  OPEN_CONNECTIONS,
  REVEAL_FILE,
} from '@dfs/contracts/desktop'
import { DESKTOP_UPLOADS_KEY } from '@dfs/contracts/uploads'
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { uploadsApi } from './client/upload-api.ts'
import { isInterruptionList, SERVICE_STOPPED } from './service-stop.ts'
import { windowApi } from './window-api.ts'

let clicked: string | undefined
let codexClicked: string | undefined
const bridge: DesktopBridge = {
  asksBeforeLeaving: true,
  codexPlugin: {
    status: () => ipcRenderer.invoke(CODEX_PLUGIN, 'status'),
    change: (change) => {
      if (codexClicked !== change || !navigator.userActivation.isActive) return Promise.reject(new Error('no-click'))
      codexClicked = undefined
      return ipcRenderer.invoke(CODEX_PLUGIN, change)
    },
  },
  installTool: (tool) => {
    if (!clicked || clicked !== tool || !navigator.userActivation.isActive) return Promise.resolve('cancelled')
    clicked = undefined
    return ipcRenderer.invoke(INSTALL_TOOL, tool)
  },
  openConnections: () => ipcRenderer.invoke(OPEN_CONNECTIONS),
  pathForFile: (file) => webUtils.getPathForFile(file),
}

if (window.top === window) {
  window.addEventListener(
    'click',
    (event) => {
      if (!event.isTrusted || !(event.target instanceof Element)) return
      clicked = event.target.closest<HTMLButtonElement>('button[data-tool]')?.dataset.tool
      codexClicked = event.target.closest<HTMLElement>('[data-codex-change]')?.dataset.codexChange
      setTimeout(() => {
        clicked = undefined
        codexClicked = undefined
      }, 0)
    },
    true,
  )
  const platform = process.platform
  const localPage =
    location.hostname === '127.0.0.1' && /^\/(?:$|(?:pair|t|new|p|g|files|settings)(?:\/|$))/.test(location.pathname)
  if (localPage && (platform === 'darwin' || platform === 'win32' || platform === 'linux')) {
    let selected = false
    const select = (event: MouseEvent | KeyboardEvent) => {
      if (!event.isTrusted || !(event.target instanceof Element)) return
      if (event instanceof KeyboardEvent && event.key !== 'Enter' && event.key !== ' ') return
      if (
        !event.target.closest(
          '[data-menu-popup="data-chat-menu"] [data-menu-item="reveal-file"]:not([aria-disabled="true"])',
        )
      )
        return
      selected = true
      setTimeout(() => {
        selected = false
      }, 0)
    }
    window.addEventListener('click', select, true)
    window.addEventListener('keydown', select, true)
    bridge.revealFile = {
      platform,
      show: (projectId, path) => {
        if (!selected || !navigator.userActivation.isActive) return Promise.resolve(false)
        selected = false
        return ipcRenderer.invoke(REVEAL_FILE, { projectId, path })
      },
    }
  }
  contextBridge.exposeInMainWorld(DESKTOP_BRIDGE, bridge)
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
