import { copyOf } from '@dfs/contracts'
import { toastManager } from '@/components/ui/toast'
import { embedded, openViewInHost } from '@/lib/host'
import { watchCopy } from '../copy/board/watch-in-editor'
import { watchRequest } from './play-request'

export const WATCH_STANDALONE = (): string => copyOf(watchCopy).needConsole

export function watchInEditor(shot: string | null) {
  if (!embedded) {
    toastManager.add({ type: 'error', title: WATCH_STANDALONE() })
    return
  }
  openViewInHost(watchRequest(shot)).catch((error: Error) =>
    toastManager.add({ type: 'error', title: copyOf(watchCopy).switchFailed, description: error.message }),
  )
}
