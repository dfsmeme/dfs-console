import type { ViewOpenRequest } from '@dfs/contracts'
import { copyOf } from '@dfs/contracts'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { embedded, openViewInHost } from '@dfs/ui/lib/host'
import type { PanelView } from '../../../shared/api'
import { playMaterialCopy } from '../copy/board/play-material'
import { playRequest } from './play-request'

export const PLAY_STANDALONE = (): string => copyOf(playMaterialCopy).needConsole

export function playMaterial(material: PanelView['materials'][number]) {
  const request = playRequest(material)
  if (request) openPlay(request)
}

export function openPlay(request: ViewOpenRequest['params']) {
  if (!embedded) {
    toastManager.add({ type: 'error', title: PLAY_STANDALONE() })
    return
  }
  openViewInHost(request).catch((error: Error) =>
    toastManager.add({ type: 'error', title: copyOf(playMaterialCopy).openFailed, description: error.message }),
  )
}
