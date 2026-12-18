import { DESKTOP_UPLOADS_KEY } from '@dfs/contracts/uploads'
import { contextBridge } from 'electron'
import { uploadsApi } from './upload-api.ts'

if (window.top === window) contextBridge.exposeInMainWorld(DESKTOP_UPLOADS_KEY, uploadsApi())
