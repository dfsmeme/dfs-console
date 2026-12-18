import { join } from 'node:path'
import { SESSION_COOKIE } from '@dfs/contracts/desktop'
import { type BrowserWindow, session } from 'electron'
import { UploadHub } from './client/uploads/hub.ts'
import { hostRequest } from './host-request.ts'

export const HOST_UPLOADS_ID = 'host'
export const HOST_UPLOADS_DIR = 'host-uploads'

export interface HostUploadsOptions {
  userDataDir: string
  origin: () => string | null
  window: () => BrowserWindow | null
  show: () => void
  log: (line: string) => void
  onChange: () => void
}

async function sessionToken(origin: string) {
  const cookies = await session.defaultSession.cookies.get({ url: origin, name: SESSION_COOKIE })
  return cookies[0]?.value ?? null
}

export function hostUploads(options: HostUploadsOptions) {
  return new UploadHub({
    userDataDir: options.userDataDir,
    queueDir: join(options.userDataDir, HOST_UPLOADS_DIR),
    local: true,
    originOf: (id) => (id === HOST_UPLOADS_ID ? options.origin() : null),
    http: () => ({
      request: hostRequest({ origin: options.origin, token: sessionToken, fetch: globalThis.fetch }),
    }),
    remote: () => {
      const window = options.window()
      if (!window || window.isDestroyed() || !options.origin()) return null
      return { id: HOST_UPLOADS_ID, contents: window.webContents }
    },
    window: options.window,
    show: options.show,
    log: options.log,
    onChange: options.onChange,
  })
}
