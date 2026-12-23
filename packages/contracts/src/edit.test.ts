import { describe, expect, it } from 'vitest'
import { EditDoc, editEnd, editText, freeLayerId, motionParams, readEdit, splitLayer } from './edit.ts'

const MOTION = {
  id: 'm1',
  kind: 'motion',
  start: 1,
  duration: 2,
  module: 'motions/count.js',
  controls: [
    { key: 'size', label: '字号', type: 'number', min: 10, max: 200, default: 80 },
    { key: 'tint', label: '颜色', type: 'color', default: '#ffcc00' },
  ],
  params: { size: 120 },
}

const doc = (...layers: object[]) => ({ version: 1, layers })
const errorOf = (...layers: object[]) => {
  const read = readEdit(JSON.stringify(doc(...layers)))
  return read.ok ? null : read.error
}

describe('剪辑的图层文件', () => {
  it('补齐默认值，写出去再读回来一样', () => {
    const read = readEdit(
      JSON.stringify(doc({ id: 'v1', kind: 'video', src: 'assets/录屏.mp4', start: 0, duration: 3 })),
    )
    if (!read.ok) throw new Error(read.error)
    expect(read.doc.layers[0]).toMatchObject({ from: 0, speed: 1, volume: 0, fit: 'contain', box: null, opacity: 1 })
    expect(readEdit(editText(read.doc))).toEqual(read)
  })

  it('写坏时说清是第几个图层、哪一项', () => {
    expect(errorOf({ id: 'v1', name: '开头', kind: 'video', src: '../秘密.mp4', start: 0, duration: 3 })).toContain(
      '第 1 个图层「开头」 的 src',
    )
    for (const src of ['https://a.com/b.mp4', '/etc/passwd', 'a/../b.mp4', '.env', 'data:video/mp4,1'])
      expect(errorOf({ id: 'v1', kind: 'video', src, start: 0, duration: 3 })).toContain('相对路径')
    expect(errorOf(MOTION, MOTION)).toContain('重复')
    expect(readEdit('{')).toMatchObject({ ok: false })
  })

  it('动效的参数按参数表查，没给的用默认值', () => {
    const { layers } = EditDoc.parse(doc(MOTION))
    const [layer] = layers
    if (layer?.kind !== 'motion') throw new Error()
    expect(motionParams(layer)).toEqual({ size: 120, tint: '#ffcc00' })
    expect(errorOf({ ...MOTION, params: { size: 999 } })).toContain('「字号」')
    expect(errorOf({ ...MOTION, params: { gone: 1 } })).toContain('gone')
    expect(errorOf({ ...MOTION, module: 'motions/count.html' })).toContain('.js')
  })

  it('切开时按速度接上素材的位置，两头的淡入淡出各归一段', () => {
    const [layer] = EditDoc.parse(
      doc({
        id: 'a',
        kind: 'audio',
        src: 'a.wav',
        from: 5,
        start: 2,
        duration: 4,
        speed: 2,
        fadeIn: 0.5,
        fadeOut: 0.5,
      }),
    ).layers
    const cut = splitLayer(layer as never, 3, 'b')
    expect(cut?.[0]).toMatchObject({ id: 'a', start: 2, duration: 1, from: 5, fadeIn: 0.5, fadeOut: 0 })
    expect(cut?.[1]).toMatchObject({ id: 'b', start: 3, duration: 3, from: 7, fadeIn: 0, fadeOut: 0.5 })
    expect(splitLayer(layer as never, 2, 'b')).toBeNull()
  })

  it('片长不算隐藏的图层，新 ID 避开用过的', () => {
    const { layers } = EditDoc.parse(doc(MOTION, { ...MOTION, id: 'm2', start: 9, hidden: true }))
    expect(editEnd({ layers })).toBe(3)
    expect(freeLayerId(['l1', 'l2'])).toBe('l3')
  })
})
