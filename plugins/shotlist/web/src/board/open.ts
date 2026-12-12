import {
  copyOf,
  EDITOR_PLUGIN_ID,
  EDITOR_SHOT_PARAM,
  STORYBOARD_PANEL_PARAM,
  STORYBOARD_PLUGIN_ID,
} from '@dfs/contracts'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { embedded, openViewInHost } from '@dfs/ui/lib/host'
import { openCopy } from '../copy/board/open'

function open(plugin: string, params: Record<string, string>) {
  if (!embedded) {
    toastManager.add({ type: 'error', title: copyOf(openCopy).needConsole })
    return
  }
  openViewInHost({ plugin, params }).catch((error: Error) =>
    toastManager.add({ type: 'error', title: copyOf(openCopy).openFailed, description: error.message }),
  )
}

export function openPanel(panel: string) {
  open(STORYBOARD_PLUGIN_ID, { [STORYBOARD_PANEL_PARAM]: panel })
}

export function openInEditor(shot: string) {
  open(EDITOR_PLUGIN_ID, { [EDITOR_SHOT_PARAM]: shot })
}
