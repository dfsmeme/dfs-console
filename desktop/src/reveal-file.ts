import { realpath, stat } from 'node:fs/promises'
import { isAbsolute, join, win32 } from 'node:path'
import { isSafeRelPath, ProjectId } from '@dfs/contracts'
import { REVEAL_FILE } from '@dfs/contracts/desktop'
import type { BrowserWindow } from 'electron'
import { handleFromPage, type PageOrigin } from './show-window.ts'

export function allowFileReveal(host: BrowserWindow, origin: PageOrigin, show: (file: string) => void) {
  const contents = host.webContents
  let generation = 0
  contents.on('did-start-navigation', ({ isMainFrame }) => {
    if (isMainFrame) generation++
  })
  host.on('blur', () => {
    generation++
  })
  handleFromPage(contents, origin, REVEAL_FILE, async (value) => {
    const { projectId, path } = (value ?? {}) as { projectId?: unknown; path?: unknown }
    if (typeof projectId !== 'string' || !ProjectId.safeParse(projectId).success) return false
    if (
      typeof path !== 'string' ||
      !path ||
      win32.isAbsolute(path) ||
      !isSafeRelPath(path, { colon: process.platform !== 'win32' })
    )
      return false

    const started = generation
    const at = origin()
    const page = contents.getURL()
    const thread = /^\/t\/(thr_[\w-]+)\/?$/.exec(new URL(page).pathname)?.[1]
    const current = () =>
      generation === started &&
      !host.isDestroyed() &&
      host.isVisible() &&
      host.isFocused() &&
      at === origin() &&
      contents.getURL() === page
    if (!at || !thread || !current()) return false

    try {
      const query = new URLSearchParams({ project: projectId, path })
      const response = await contents.session.fetch(`${at}/api/threads/${thread}/files/local-path?${query}`, {
        redirect: 'error',
        cache: 'no-store',
      })
      if (!response.ok) return false
      const { dir } = await response.json()
      if (typeof dir !== 'string' || !isAbsolute(dir)) return false
      const file = join(dir, path)
      if ((await realpath(file)) !== file || !(await stat(file)).isFile() || !current()) return false
      show(file)
      return true
    } catch {
      return false
    }
  })
}
