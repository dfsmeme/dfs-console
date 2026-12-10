import { contextBridge, ipcRenderer } from 'electron'
import { CLIENT_CHANNELS, type ClientState, type DesktopClientApi } from './ui-state.ts'

const api: DesktopClientApi = {
  state: () => ipcRenderer.invoke(CLIENT_CHANNELS.state),
  onState: (listener) => {
    ipcRenderer.on(CLIENT_CHANNELS.changed, (_event, state: ClientState) => listener(state))
  },
  choose: (mode) => ipcRenderer.invoke(CLIENT_CHANNELS.choose, mode),
  add: (input) => ipcRenderer.invoke(CLIENT_CHANNELS.add, input),
  open: (id) => ipcRenderer.invoke(CLIENT_CHANNELS.open, id),
  rename: (id, name) => ipcRenderer.invoke(CLIENT_CHANNELS.rename, id, name),
  remove: (id) => ipcRenderer.invoke(CLIENT_CHANNELS.remove, id),
  retry: () => ipcRenderer.invoke(CLIENT_CHANNELS.retry),
  showList: () => ipcRenderer.invoke(CLIENT_CHANNELS.showList),
  switchToHost: () => ipcRenderer.invoke(CLIENT_CHANNELS.switchToHost),
}

contextBridge.exposeInMainWorld('dfsClient', api)
