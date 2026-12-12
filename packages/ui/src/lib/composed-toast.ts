import { copyOf } from '@dfs/contracts'
import { toastManager } from '../components/ui/toast'
import { composedToastCopy } from '../copy/lib/composed-toast'
import { onComposeSent } from './host'

export const COMPOSED_TOAST_MS = 5000

export function showComposedToast(handoff: string) {
  const id = toastManager.add({
    title: copyOf(composedToastCopy).filled,
    type: 'success',
    timeout: 0,
  })
  const close = () => {
    clearTimeout(timer)
    stopListening()
    toastManager.close(id)
  }
  const timer = setTimeout(close, COMPOSED_TOAST_MS)
  const stopListening = onComposeSent((sent) => {
    if (sent.handoff === handoff) close()
  })
}
