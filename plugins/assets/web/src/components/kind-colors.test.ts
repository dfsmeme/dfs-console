import { ASSET_KINDS } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import indexCss from '../index.css?raw'

function kindHues(selector: string) {
  const block =
    [...indexCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(
      ([, head, body]) => head?.trim() === selector && body?.includes('--kind-'),
    )?.[2] ?? ''
  return Object.fromEntries(
    [...block.matchAll(/--kind-([a-z]+): var\(--color-([a-z]+)-\d+\)/g)].map(([, kind, hue]) => [kind, hue]),
  )
}

describe('素材种类的圆点颜色', () => {
  it('六种各有颜色，亮色、暗色下色相都不重复（实拍和图片不能都是橙色系）', () => {
    for (const selector of [':root', '.dark']) {
      const hues = kindHues(selector)
      expect(Object.keys(hues).sort()).toEqual([...ASSET_KINDS].sort())
      const families = Object.values(hues).map((hue) => (hue === 'amber' || hue === 'yellow' ? 'orange' : hue))
      expect(new Set(families).size).toBe(families.length)
    }
  })
})
