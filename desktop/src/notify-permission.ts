import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ASK_NOTIFY, OPEN_NOTIFY_SETTINGS } from '@dfs/contracts/desktop'
import type { WebContents } from 'electron'
import { handleFromPage, type PageOrigin } from './show-window.ts'

export const NOTIFY_ASKED_FILE = 'notify-asked.json'

export function notifySettingsUrl(appId: string) {
  return `x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=${encodeURIComponent(appId)}`
}

export interface NotifyPermissionOptions {
  platform?: string
  appId: string
  userDataDir: string
  request: () => unknown
  openUrl: (url: string) => Promise<void>
  log: (line: string) => void
}

export class NotifyPermission {
  readonly #options: NotifyPermissionOptions
  readonly #file: string
  #asked: boolean

  constructor(options: NotifyPermissionOptions) {
    this.#options = options
    this.#file = join(options.userDataDir, NOTIFY_ASKED_FILE)
    this.#asked = existsSync(this.#file)
  }

  allow(contents: WebContents, origin: PageOrigin, focused: () => boolean) {
    if ((this.#options.platform ?? process.platform) !== 'darwin') return
    handleFromPage(contents, origin, ASK_NOTIFY, (byHand) => {
      if (byHand === true || (!this.#asked && focused())) this.#ask()
    })
    handleFromPage(contents, origin, OPEN_NOTIFY_SETTINGS, () =>
      this.#options.openUrl(notifySettingsUrl(this.#options.appId)),
    )
  }

  #ask() {
    this.#options.request()
    if (this.#asked) return
    this.#asked = true
    try {
      mkdirSync(dirname(this.#file), { recursive: true })
      writeFileSync(this.#file, `${JSON.stringify({ askedAt: new Date().toISOString() })}\n`)
    } catch (error) {
      this.#options.log((error as Error).message)
    }
  }
}
