import { copyOf, listSeparator, localized, STYLE_SECTION_LIMIT } from '@dfs/contracts'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { copyText } from '@dfs/ui/lib/clipboard'
import { copyStyle, fetchStages, fetchStyle } from '@/lib/api'
import { effectCard, styleCard } from '@/lib/refer-card'
import { effectView, navigate, styleView } from '@/lib/view-state'
import { overlongSections, sectionList } from '../../../shared/sections'
import { itemActionsCopy } from '../copy/library/item-actions'
import type { ShelfItem } from './shelf'

export const openItem = (item: Pick<ShelfItem, 'type' | 'id'>) =>
  void navigate(item.type === 'style' ? styleView(item.id) : effectView(item.id))

export const itemCard = (item: ShelfItem) => (item.type === 'style' ? styleCard(item) : effectCard(item))

const EXPORT_NOTE_MS = 15_000

export async function noteExport(id: string) {
  const result = await fetchStyle(id).catch(() => null)
  const long = result?.ok ? overlongSections(result.style.sections) : []
  if (!long.length) return
  const stages = await fetchStages().catch(() => null)
  const sections = sectionList(
    stages?.stages ?? [],
    long.map((section) => section.id),
  )
  const copy = copyOf(itemActionsCopy)
  const nameOf = (id: string) => localized(sections.find((section) => section.id === id)?.name ?? id)
  toastManager.add({
    type: 'warning',
    id: `export:${id}`,
    title: copy.cantReimport,
    description: copy.exportTooLong(
      long.map((section) => copy.sectionLength(nameOf(section.id), section.length)).join(listSeparator()),
      STYLE_SECTION_LIMIT,
    ),
    timeout: EXPORT_NOTE_MS,
  })
}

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
