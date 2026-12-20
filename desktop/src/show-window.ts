import { SHOW_WINDOW } from '@dfs/contracts/desktop'
import type { WebContents } from 'electron'

export type PageOrigin = () => string | null

export function handleFromPage(
  contents: WebContents,
  origin: PageOrigin,
  channel: string,
  run: (value: unknown) => unknown,
) {
  contents.ipc.handle(channel, (event, value: unknown) => {
    const frame = event.senderFrame
    if (!frame || frame !== contents.mainFrame || frame.origin !== origin()) throw new Error('Invalid desktop sender')
    return run(value)
  })
}

export function allowShowWindow(contents: WebContents, origin: PageOrigin, show: () => void) {
  handleFromPage(contents, origin, SHOW_WINDOW, () => show())
}
