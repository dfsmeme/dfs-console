import type { Seam } from '@dfs/contracts'
import type { FrameBlock, RelayBlock, SeamRelay } from '../shared/api.ts'

export const BACKDROP_SHARE = 0.6

export function relayBlocks(blocks: readonly FrameBlock[], width: number, height: number): RelayBlock[] {
  return blocks.flatMap((block) => {
    if (block.caption || !block.name) return []
    const left = Math.max(0, block.x)
    const top = Math.max(0, block.y)
    const right = Math.min(width, block.x + block.width)
    const bottom = Math.min(height, block.y + block.height)
    if (right <= left || bottom <= top) return []
    if ((right - left) * (bottom - top) >= BACKDROP_SHARE * width * height) return []
    return [
      {
        name: block.name,
        x: left / width,
        y: top / height,
        width: (right - left) / width,
        height: (bottom - top) / height,
      },
    ]
  })
}

export interface RelaySide {
  hasFrame: boolean
  blocks: RelayBlock[] | null
}

export function seamRelay(seam: Pick<Seam, 'motions'>, before: RelaySide, after: RelaySide): SeamRelay {
  if (!before.hasFrame || !after.hasFrame) return { kind: 'noFrame', names: [] }
  if (!before.blocks || !after.blocks) return { kind: 'unmeasured', names: [] }
  const there = new Set(after.blocks.map((block) => block.name))
  const names = [...new Set(before.blocks.map((block) => block.name))].filter((name) => there.has(name))
  if (names.length) return { kind: 'linked', names }
  return { kind: seam.motions.length ? 'unrelayed' : 'apart', names: [] }
}

export function relaysOf(seams: readonly Seam[], sideOf: (shot: string) => RelaySide) {
  return seams.map((seam) => ({ ...seam, relay: seamRelay(seam, sideOf(seam.after), sideOf(seam.before)) }))
}

export interface KeptRun {
  kept: string[]
  breaksAfter: number | null
  measured: boolean
}

export function keptThrough(sides: readonly RelaySide[]): KeptRun {
  const measured = sides.every((side) => side.hasFrame && side.blocks)
  const names = sides.map((side) => new Set((side.blocks ?? []).map((block) => block.name)))
  const [first, ...rest] = names
  const kept = [...(first ?? [])].filter((name) => rest.every((set) => set.has(name)))
  let breaksAfter: number | null = null
  for (let at = 0; at + 1 < names.length; at++) {
    const here = names[at] as Set<string>
    const next = names[at + 1] as Set<string>
    if (![...here].some((name) => next.has(name))) {
      breaksAfter = at
      break
    }
  }
  return { kept, breaksAfter, measured }
}
