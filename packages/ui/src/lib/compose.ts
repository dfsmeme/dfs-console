import { copyOf } from '@dfs/contracts'
import { toastManager } from '../components/ui/toast'
import { composeCopy } from '../copy/lib/compose'
import { ownerOfSearch } from './app-url'
import { showComposedToast } from './composed-toast'
import { errorFailure, HOST_SILENT } from './failure'
import { type ComposeParams, composeInHost, embedded, NOT_EMBEDDED_MESSAGE } from './host'
import { pluginId } from './plugin-page'

export type ComposedText = { ok: true; title: string; text: string } | { ok: false; error: string }

function failed(description: string) {
  toastManager.add({ title: copyOf(composeCopy).fillFailed, description, type: 'error' })
  return false
}

export async function compose(
  composed: ComposedText,
  { showToast = true, ...extra }: Partial<ComposeParams> & { showToast?: boolean } = {},
): Promise<boolean> {
  if (!embedded) return failed(NOT_EMBEDDED_MESSAGE())
  if (!composed.ok) return failed(composed.error)
  try {
    const handoff = extra.handoff ?? `${pluginId()}-${Date.now()}`
    await composeInHost({ ...extra, title: composed.title, text: composed.text, handoff })
    if (showToast) showComposedToast(handoff)
    return true
  } catch (error) {
    return failed(errorFailure(error, HOST_SILENT()).reason)
  }
}

export const CAN_REFER = embedded && ownerOfSearch(window.location.search) !== null
