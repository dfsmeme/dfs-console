import { DESKTOP_WINDOW_KEY } from '@dfs/contracts/desktop'
import { DESKTOP_UPLOADS_KEY } from '@dfs/contracts/uploads'
import { contextBridge } from 'electron'
import { windowApi } from '../window-api.ts'
import { uploadsApi } from './upload-api.ts'

if (window.top === window) {
  contextBridge.exposeInMainWorld(DESKTOP_UPLOADS_KEY, uploadsApi())
  contextBridge.exposeInMainWorld(DESKTOP_WINDOW_KEY, windowApi())
}
