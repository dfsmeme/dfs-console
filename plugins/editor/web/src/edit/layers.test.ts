import { EditDoc, type EditLayer, type EditLayerInput } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { cropOf, cutsOf, duplicated, laneRows, restacked, snapped, trimEnd, trimStart, withSpeed } from './layers'

const docOf = (...layers: EditLayerInput[]) => EditDoc.parse({ version: 1, layers })
const text = (id: string, start: number, duration = 1): EditLayerInput => ({
  kind: 'text',
  id,
  start,
  duration,
  text: id,
})
const image = (id: string, start: number, duration = 1): EditLayerInput => ({
  kind: 'image',
  id,
  start,
  duration,
  src: 'a.png',
})
const audio = (id: string, start: number, duration = 1): EditLayerInput => ({
  kind: 'audio',
  id,
  start,
  duration,
  src: 'a.wav',
})
const rows = (doc: EditDoc) => laneRows(doc).map(({ layers }) => layers.map(({ id }) => id).join())
const only = (layer: EditLayerInput) => docOf(layer).layers[0] as EditLayer

describe('图层排成几行', () => {
  it('接着的画面一行，盖在上面的在上一行，声音在最下面', () => {
    const doc = docOf(
      image('a', 0),
      image('b', 1),
      text('t', 0),
      text('u', 1),
      audio('v', 0),
      audio('w', 0.5),
      audio('x', 1),
    )
    expect(rows(doc)).toEqual(['t,u', 'a,b', 'v,x', 'w'])
  })

  it('叠着的画面不并到被盖住的那一行下面去', () => {
    const doc = docOf(image('a', 0, 3), text('t', 0, 3), image('b', 1, 1))
    expect(rows(doc)).toEqual(['b', 't', 'a'])
  })
})

describe('改一层', () => {
  const video = only({ kind: 'video', id: 'v', start: 2, duration: 4, src: 'v.mp4', from: 1, speed: 2 })

  it('裁开头跟着改取用位置，不早过素材开头', () => {
    expect(trimStart(video, 3)).toMatchObject({ start: 3, duration: 3, from: 3 })
    expect(trimStart(video, 0)).toMatchObject({ start: 1.5, duration: 4.5, from: 0 })
  })

  it('裁结尾不超过素材长度；变速后用的还是同一段', () => {
    expect(trimEnd(video, 20, 11)).toMatchObject({ duration: 5 })
    expect(trimEnd(video, 2, 11).duration).toBe(0.1)
    expect(withSpeed(video, 1)).toMatchObject({ speed: 1, duration: 8 })
  })

  it('吸到最近的一处', () => {
    expect(snapped([1.02, 2.1], [1, 2.05], 0.1)).toMatchObject({ at: 1 })
    expect(snapped([1.5], [1, 2], 0.1)).toBeNull()
  })

  it('上下移只和叠着的换，没有叠着的就不动', () => {
    const doc = docOf(image('a', 0), image('far', 5), text('t', 0))
    expect(restacked(doc, 'a', 1)?.layers.map(({ id }) => id)).toEqual(['far', 't', 'a'])
    expect(restacked(doc, 'a', -1)).toBeNull()
  })

  it('复制的接在后面，有自己的 ID', () => {
    const copy = duplicated(docOf(text('t', 1, 2)), only(text('t', 1, 2)))
    expect(copy.doc.layers[1]).toMatchObject({ id: copy.id, start: 3, text: 't' })
  })
})

describe('裁切', () => {
  it('四边各裁多少和取哪一块互相换得回来，裁得再多也留一点，一点没裁就是整个', () => {
    const crop = cropOf({ left: 30, top: 10, right: 20, bottom: 0 })
    expect(crop).toEqual({ x: 0.3, y: 0.1, width: 0.5, height: 0.9 })
    expect(cutsOf(crop)).toEqual({ left: 30, top: 10, right: 20, bottom: 0 })
    expect(cropOf(cutsOf(null))).toBeNull()
    const most = cropOf({ left: 100, top: 60, right: 0, bottom: 60 })
    const layer = { kind: 'image' as const, id: 'a', start: 0, duration: 1, src: 'a.png', crop: most }
    expect(EditDoc.safeParse({ version: 1, layers: [layer] }).success).toBe(true)
  })
})
