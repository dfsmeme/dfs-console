import {
  DESKTOP_UPLOAD_CHANNELS as C,
  DESKTOP_UPLOADS_KEY,
  type DesktopUploadState,
  type DfsUploadsApi,
} from '@dfs/contracts/uploads'
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { buildEntries } from './upload-entries.ts'

const api: DfsUploadsApi = {
  add: async (files, folderPaths, target) => {
    const entries = await buildEntries(files, folderPaths, {
      pathOf: (file) => webUtils.getPathForFile(file),
      spoolOpen: (size) => ipcRenderer.invoke(C.spoolOpen, size),
      spoolWrite: (id, bytes) => ipcRenderer.invoke(C.spoolWrite, id, bytes),
      spoolClose: (id) => ipcRenderer.invoke(C.spoolClose, id),
    })
    return ipcRenderer.invoke(C.add, entries, target)
  },
  act: (action, ref) => ipcRenderer.invoke(C.action, action, ref),
  clearFinished: () => ipcRenderer.invoke(C.clearFinished),
  state: () => ipcRenderer.invoke(C.state),
  reselect: (itemId) => ipcRenderer.invoke(C.reselect, itemId),
  onState: (listener) => {
    const handler = (_event: unknown, state: DesktopUploadState) => listener(state)
    ipcRenderer.on(C.changed, handler)
    return () => {
      ipcRenderer.off(C.changed, handler)
    }
  },
  onOpenPanel: (listener) => {
    const handler = () => listener()
    ipcRenderer.on(C.openPanel, handler)
    return () => {
      ipcRenderer.off(C.openPanel, handler)
    }
  },
}

if (window.top === window) contextBridge.exposeInMainWorld(DESKTOP_UPLOADS_KEY, api)
