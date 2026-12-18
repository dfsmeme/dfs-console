import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { session, WebContentsView } from 'electron'
import { CLIENT_FILES } from '../../scripts/dev-files.ts'
import type { ClientShell } from '../client/shell.ts'
import { Editing } from './sync.ts'

const TIMEOUT = 8000
export const SCHEME = 'dfs-client'
const PARTITION = 'development-ui'

const ready = `new Promise(resolve => {
  function check() {
    const root = document.querySelector('#app[aria-busy="false"][data-view]')
    if (root?.querySelector('main') && root.querySelector('header') && root.querySelector('footer')) {
      observer.disconnect()
      resolve([...document.styleSheets].some(sheet => sheet.cssRules.length > 0))
    }
  }
  const observer = new MutationObserver(check)
  observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true })
  check()
})`

const freeze = `(() => {
  const root = document.getElementById('app')
  if (root?.hasAttribute('data-editing')) return false
  if (root) root.inert = true
  return true
})()`

export function pageLoader(client: ClientShell, shellDir: string) {
  const partition = session.fromPartition(PARTITION)
  const assets = new Map<string, Buffer>()
  partition.setPermissionRequestHandler((_contents, _permission, grant) => grant(false))
  partition.setPermissionCheckHandler(() => false)
  partition.webRequest.onBeforeRequest((details, respond) => respond({ cancel: !assets.has(details.url) }))
  partition.protocol.handle(SCHEME, ({ url }) => {
    const data = assets.get(url)
    if (!data) return new Response(null, { status: 404 })
    return new Response(new Uint8Array(data), {
      headers: {
        'Content-Type': url.endsWith('.html')
          ? 'text/html; charset=utf-8'
          : url.endsWith('.js')
            ? 'text/javascript'
            : 'text/css',
        'Cache-Control': 'no-store',
        'Content-Security-Policy':
          "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'",
      },
    })
  })

  return async ({ dir }: { dir: string }) => {
    const origin = `${SCHEME}://${randomUUID()}/`
    const files = CLIENT_FILES.map((file) => ({ url: origin + file, bytes: readFileSync(join(dir, file)) }))
    const view = new WebContentsView({
      webPreferences: {
        preload: join(shellDir, 'preload.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        session: partition,
      },
    })
    view.setVisible(false)
    const contents = view.webContents
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-navigate', (event) => event.preventDefault())
    for (const { url, bytes } of files) assets.set(url, bytes)
    contents.once('destroyed', () => {
      for (const { url } of files) assets.delete(url)
    })
    const { current, commit, discard } = client.previewUi(view)
    let timer: NodeJS.Timeout | undefined
    let frozen = false
    let failed = false
    contents.on('console-message', ({ level }) => {
      if (level === 'error') failed = true
    })
    const rollback = () => {
      discard()
      if (frozen && current.webContents && !current.webContents.isDestroyed()) {
        frozen = false
        void current.webContents.executeJavaScript("document.getElementById('app').inert = false").catch(() => {})
      }
    }
    try {
      const load = async () => {
        await contents.loadURL(`${origin}ui/index.html`)
        if (!(await contents.executeJavaScript(ready)) || failed) throw new Error('Client page failed to load')
      }
      await Promise.race([
        load(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Client page timed out')), TIMEOUT)
        }),
      ])
      frozen =
        !current.webContents || current.webContents.isCrashed() || (await current.webContents.executeJavaScript(freeze))
      if (!frozen) throw new Editing()
      return { commit, discard: rollback }
    } catch (error) {
      rollback()
      throw error
    } finally {
      clearTimeout(timer)
    }
  }
}
