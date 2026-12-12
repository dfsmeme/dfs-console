import { copyOf } from '@dfs/contracts'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { copyText } from '@dfs/ui/lib/clipboard'
import { clipboardCopy } from '../copy/lib/clipboard'

export async function copyPath(path: string) {
  const copied = await copyText(path)
  toastManager.add(
    copied
      ? { title: copyOf(clipboardCopy).copied, description: path, type: 'success' }
      : { title: copyOf(clipboardCopy).failed, description: path, type: 'error' },
  )
}
