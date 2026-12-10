import { copyOf } from '@dfs/contracts'
import type { AssetDetail } from '../../../shared/api'
import { playSourceCopy } from '../copy/library/play-source'

export type PlaySource = 'preview' | 'file'

type Playable = Pick<AssetDetail, 'derived' | 'originalPlayable'>

export function defaultSource(asset: Playable): PlaySource | null {
  if (asset.derived.preview === 'ready') return 'preview'
  if (asset.originalPlayable) return 'file'
  return null
}

export interface OriginalToggleState {
  pressed: boolean
  enabled: boolean
  label: string
  disabledReason: string | null
}

export const ORIGINAL_UNPLAYABLE = (): string => copyOf(playSourceCopy).originalUnsupported
export const NO_PREVIEW = (): string => copyOf(playSourceCopy).noPreview

export function originalToggle(asset: Playable, source: PlaySource | null): OriginalToggleState | null {
  if (source === null) return null
  const pressed = source === 'file'
  const label = pressed ? copyOf(playSourceCopy).viewingOriginal : copyOf(playSourceCopy).viewOriginal
  if (asset.derived.preview === 'ready' && asset.originalPlayable)
    return { pressed, enabled: true, label, disabledReason: null }
  return {
    pressed,
    enabled: false,
    label,
    disabledReason: asset.originalPlayable ? NO_PREVIEW() : ORIGINAL_UNPLAYABLE(),
  }
}
