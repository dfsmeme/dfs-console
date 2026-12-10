import { ASSETS_PLUGIN_ID, copyOf, EDITOR_PLUGIN_ID, EDITOR_SHOT_PARAM, type ViewOpenRequest } from '@dfs/contracts'
import type { PanelView } from '../../../shared/api'
import { playRequestCopy } from '../copy/board/play-request'

type Material = PanelView['materials'][number]

export function playRequest(material: Material): ViewOpenRequest['params'] | null {
  if (material.ref?.kind !== 'asset' || material.state?.missing) return null
  const params: Record<string, string> = { asset: material.ref.assetId }
  if (material.segment) {
    params.from = String(material.segment.start)
    params.to = String(material.segment.end)
  }
  return { plugin: ASSETS_PLUGIN_ID, params }
}

export function playLabel(material: Material) {
  return material.segment ? copyOf(playRequestCopy).playSegment : copyOf(playRequestCopy).viewMaterial
}

export function watchRequest(shot: string | null): ViewOpenRequest['params'] {
  return { plugin: EDITOR_PLUGIN_ID, params: shot ? { [EDITOR_SHOT_PARAM]: shot } : {} }
}
