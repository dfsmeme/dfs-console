import { copyOf } from '@dfs/contracts'
import { toastManager } from '@/components/ui/toast'
import { clipboardCopy } from '../copy/lib/clipboard'

function copyWithSelection(text: string) {
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.append(area)
  area.select()
  try {
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    area.remove()
  }
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return copyWithSelection(text)
  }
}

export async function copyPath(path: string) {
  const copied = await copyText(path)
  toastManager.add(
    copied
      ? { title: copyOf(clipboardCopy).copied, description: path, type: 'success' }
      : { title: copyOf(clipboardCopy).failed, description: path, type: 'error' },
  )
}
