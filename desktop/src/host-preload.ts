import { DESKTOP_BRIDGE, type DesktopBridge } from '@dfs/contracts/desktop'
import { contextBridge, webUtils } from 'electron'

const bridge: DesktopBridge = {
  pathForFile: (file) => webUtils.getPathForFile(file),
}

contextBridge.exposeInMainWorld(DESKTOP_BRIDGE, bridge)
