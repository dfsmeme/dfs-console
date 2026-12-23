import { copyOf } from '@dfs/contracts'
import { type BaseWindow, dialog, type WebContents } from 'electron'
import { leavePageCopy } from './copy/leave-page.ts'

export interface LeaveOptions {
  title: string
  decide?: () => 'leave' | 'stay' | null
  stayed?: () => void
}

function confirmLeave(window: BaseWindow | null, title: string) {
  if (!window || window.isDestroyed() || !window.isVisible() || window.isMinimized()) return false
  const copy = copyOf(leavePageCopy)
  const choice = dialog.showMessageBoxSync(window, {
    type: 'question',
    title,
    message: copy.title,
    detail: copy.body,
    buttons: [copy.leave, copy.stay],
    defaultId: 1,
    cancelId: 1,
  })
  return choice === 0
}

export function askBeforeLeaving(contents: WebContents, window: () => BaseWindow | null, options: LeaveOptions) {
  contents.on('will-prevent-unload', (event) => {
    const decided = options.decide?.() ?? null
    if (decided ? decided === 'leave' : confirmLeave(window(), options.title)) event.preventDefault()
    else options.stayed?.()
  })
  contents.on('did-create-window', (child) =>
    askBeforeLeaving(child.webContents, () => child, { title: options.title }),
  )
}
