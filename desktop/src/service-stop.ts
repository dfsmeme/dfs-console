import { copyOf } from '@dfs/contracts'
import { IDLE_REASONS, type IdleReason, maintenanceBlockText } from '@dfs/contracts/desktop'
import type { WebContents, WebFrameMain } from 'electron'
import { mainCopy } from './copy/main.ts'

export const SERVICE_STOPPED = 'dfs-local-service-stopped'

export function isInterruptionList(value: unknown): value is IdleReason[] {
  return (
    Array.isArray(value) &&
    value.length <= IDLE_REASONS.length &&
    Array.from(value).every((reason) => IDLE_REASONS.includes(reason))
  )
}

export function watchServiceStop(contents: WebContents, origin: () => string | null) {
  let page: WebFrameMain | null = null
  let interrupted: IdleReason[] | null = null
  contents.on('did-navigate', () => {
    page = contents.mainFrame.origin === origin() ? contents.mainFrame : null
    interrupted = null
  })
  contents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (!isMainFrame) return
    if (!isSameDocument) page = null
    interrupted = null
  })
  contents.on('did-navigate-in-page', (_event, _url, isMainFrame) => {
    if (isMainFrame) interrupted = null
  })
  contents.ipc.on(SERVICE_STOPPED, (event, reasons: unknown) => {
    if (!page || event.sender !== contents || event.senderFrame !== page || page !== contents.mainFrame) return
    if (page.origin === origin() && isInterruptionList(reasons)) interrupted = reasons
  })
  return () => {
    const result = interrupted
    interrupted = null
    page = null
    return result
  }
}

export function disconnectText(interrupted: IdleReason[] | null, platform = process.platform) {
  const copy = copyOf(mainCopy)
  if (!interrupted) return copy.disconnected
  const reopen = platform === 'win32' || platform === 'darwin' ? copy.reopen[platform] : copy.reopen.linux
  const lines = [copy.serviceStopped, reopen]
  if (interrupted.length) lines.push('', copy.interrupted, ...interrupted.map((reason) => maintenanceBlockText(reason)))
  return lines.join('\n')
}
