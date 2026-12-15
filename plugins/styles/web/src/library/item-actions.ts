import { copyOf } from '@dfs/contracts'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { copyText } from '@dfs/ui/lib/clipboard'
import { copyStyle } from '@/lib/api'
import { effectCard, styleCard } from '@/lib/refer-card'
import { effectView, navigate, styleView } from '@/lib/view-state'
import { itemActionsCopy } from '../copy/library/item-actions'
import type { ShelfItem } from './shelf'

export const openItem = (item: Pick<ShelfItem, 'type' | 'id'>) =>
  void navigate(item.type === 'style' ? styleView(item.id) : effectView(item.id))

export const itemCard = (item: ShelfItem) => (item.type === 'style' ? styleCard(item) : effectCard(item))

export function copyAsNew(id: string) {
  copyStyle(id)
    .then((result) => {
      const copy = copyOf(itemActionsCopy)
      if (!result.ok) return toastManager.add({ type: 'error', title: copy.duplicateFailed, description: result.error })
      toastManager.add({ type: 'success', title: copy.duplicated, description: result.style.name })
      void navigate(styleView(result.style.id))
    })
    .catch((caught: Error) =>
      toastManager.add({ type: 'error', title: copyOf(itemActionsCopy).duplicateFailed, description: caught.message }),
    )
}

export function copyLook(name: string, look: string) {
  const copy = copyOf(itemActionsCopy)
  if (!look.trim()) return toastManager.add({ type: 'error', title: copy.lookEmpty, description: name })
  void copyText(look).then((copied) =>
    toastManager.add(
      copied
        ? { type: 'success', title: copy.lookCopied, description: name }
        : { type: 'error', title: copy.copyFailed, description: copy.clipboardDenied },
    ),
  )
}
