import { useEffect, useRef } from 'react'
import { navigate } from '@/lib/router'
import { registerViewHandler } from '@/lib/view-bridge'
import { openTargetOf, viewOpenOutcome } from '@/lib/view-open'
import type { TabLabel } from '@/lib/work-panel'
import type { PluginStatus } from '../../../shared/api'

export type OpenInPanel = (tab: string, params: string, label: TabLabel | null) => void

export function useViewOpen(
  owner: string | null,
  conversationProject: string | null,
  projectPlugins: readonly PluginStatus[] | null,
  globalPlugins: readonly PluginStatus[] | null,
  openInPanel: OpenInPanel | null = null,
) {
  const latest = useRef({ conversationProject, projectPlugins, globalPlugins, openInPanel })
  latest.current = { conversationProject, projectPlugins, globalPlugins, openInPanel }
  useEffect(() => {
    if (owner === null) return
    return registerViewHandler(owner, 'open', (request) => {
      const known = latest.current
      const project = known.openInPanel ? known.conversationProject : null
      const target = openTargetOf(request.plugin, request.project, known.projectPlugins, known.globalPlugins)
      const outcome = viewOpenOutcome(request, project, target)
      if (!outcome.ok) return outcome.error
      if (outcome.kind === 'panel' && known.openInPanel) known.openInPanel(outcome.tab, outcome.params, outcome.label)
      else if (outcome.kind === 'navigate') navigate(outcome.path)
      return null
    })
  }, [owner])
}
