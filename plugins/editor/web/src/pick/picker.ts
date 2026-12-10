import type { PickComposition, SourceLocation } from '@dfs/contracts'
import { type RefObject, useMemo } from 'react'
import { paintedElementAt } from './hit'
import {
  type Box,
  layerBox,
  layersAt,
  layerText,
  ownerComponents,
  type RegistrationCandidates,
  registrationsOf,
  relativeLocation,
  sourceChain,
} from './layers'
import { clipToComposition, type PickKeys, type SelectedLayer, toComposition } from './selection'
import { fetchStill, type Still, warmStills } from './shot'

export interface PickHover {
  name: string
  at: SourceLocation | null
  box: Box
  detail?: string
}

export interface Picker {
  composition: PickComposition
  hover: (x: number, y: number) => Promise<PickHover | null>
  layers: (x: number, y: number) => Promise<SelectedLayer[] | null>
  still: (frame: number) => Promise<Still>
  warm: () => void
}

export function useRemotionPicker({
  frameRef,
  composition,
  roots,
  elementKeysFor,
}: {
  frameRef: RefObject<HTMLElement | null>
  composition: PickComposition & { component: unknown }
  roots: readonly string[]
  elementKeysFor: (candidates: RegistrationCandidates) => PickKeys
}): Picker {
  return useMemo(() => {
    const locate = (source: Parameters<typeof relativeLocation>[0]) => relativeLocation(source, roots)
    const shown = (box: Box | null, frame: Element) =>
      box ? clipToComposition(toComposition(box, frame.getBoundingClientRect(), composition.width), composition) : null
    const hover = (x: number, y: number): PickHover | null => {
      const frame = frameRef.current
      if (!frame) return null
      const element = paintedElementAt(x, y, frame)
      const layer = element ? layersAt(element, composition.component)[0] : undefined
      const box = layer ? shown(layerBox(layer), frame) : null
      return layer && box ? { name: layer.label ?? layer.name, at: layer.at ? locate(layer.at) : null, box } : null
    }
    const layers = (x: number, y: number): SelectedLayer[] | null => {
      const frame = frameRef.current
      const element = frame ? paintedElementAt(x, y, frame) : null
      const found = element ? layersAt(element, composition.component) : []
      if (!frame || !found.length) return null
      return found.map<SelectedLayer>((layer, index) => {
        const candidates = registrationsOf(layer.fiber)
        return {
          kind: layer.kind,
          name: layer.name,
          label: layer.label,
          at: layer.at ? locate(layer.at) : null,
          box: shown(layerBox(layer), frame),
          text: layerText(layer),
          components: ownerComponents(layer.fiber, locate),
          target: {
            sources: sourceChain(found, index),
            src: candidates.media?.src ?? null,
            keys: elementKeysFor(candidates),
          },
        }
      })
    }
    return {
      composition: {
        id: composition.id,
        width: composition.width,
        height: composition.height,
        fps: composition.fps,
        durationInFrames: composition.durationInFrames,
      },
      hover: async (x, y) => hover(x, y),
      layers: async (x, y) => layers(x, y),
      still: (frame) => fetchStill(composition.id, frame),
      warm: warmStills,
    }
  }, [frameRef, composition, roots, elementKeysFor])
}
