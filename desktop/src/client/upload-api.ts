import { type DesktopUploadState, type DfsUploadsApi, uploadChannels } from '@dfs/contracts/uploads'
import { ipcRenderer, webUtils } from 'electron'
import { buildEntries } from './upload-entries.ts'

export function uploadsApi(local = false): DfsUploadsApi {
  const C = uploadChannels(local)
  return {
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
}
