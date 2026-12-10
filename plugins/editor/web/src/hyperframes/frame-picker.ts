import type { PickComposition } from '@dfs/contracts'
import { hyperframesStillUrl, locateHyperframesElements } from '@/lib/api'
import type { Picker, PickHover } from '@/pick/picker'
import { fetchStillFrom } from '@/pick/shot'
import { elementName, elementRefs, type FramePickReply, frameLayers, toCompositionBox } from './frame-pick'

export interface FramePickSource {
  pick: (mode: 'hover' | 'select', x: number, y: number) => Promise<FramePickReply | null>
  frame: () => HTMLElement | null
}

function fileName(path: string | null) {
  return path ? (path.split('/').pop() ?? path) : 'index.html'
}

export function hyperframesPicker(slug: string, composition: PickComposition, source: FramePickSource): Picker {
  const point = (x: number, y: number) => {
    const frame = source.frame()?.getBoundingClientRect()
    if (!frame || frame.width <= 0 || frame.height <= 0) return null
    const fx = (x - frame.left) / frame.width
    const fy = (y - frame.top) / frame.height
    return fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1 ? { x: fx, y: fy } : null
  }
  const ask = async (mode: 'hover' | 'select', x: number, y: number) => {
    const at = point(x, y)
    const reply = at ? await source.pick(mode, at.x, at.y) : null
    return reply?.chain.length ? reply : null
  }
  return {
    composition,
    hover: async (x, y): Promise<PickHover | null> => {
      const reply = await ask('hover', x, y)
      const element = reply?.chain[0]
      const box = reply && element ? toCompositionBox(element.rect, reply.root, composition) : null
      if (!element || !box) return null
      const file = element.host ? (reply?.chain[1]?.file ?? null) : element.file
      return { name: element.name ?? elementName(element), at: null, box, detail: fileName(file) }
    },
    layers: async (x, y) => {
      const reply = await ask('select', x, y)
      if (!reply) return null
      const located = await locateHyperframesElements(slug, { elements: elementRefs(reply.chain) }).catch(() => null)
      return frameLayers(reply, located?.at ?? [], composition)
    },
    still: (frame) => fetchStillFrom(hyperframesStillUrl(slug, frame / composition.fps)),
    warm: () => {},
  }
}
