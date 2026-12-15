import { describe, expect, it } from 'vitest'
import { clusterOverlaps, condense } from './condense'

const segment = (key: string, from: number, to: number, group: string | null = null) => ({ key, from, to, group })
const keys = (clusters: readonly { items: readonly { key: string }[] }[]) =>
  clusters.map(({ items }) => items.map(({ key }) => key).join(''))

describe('太窄时合并', () => {
  const shots = [
    segment('a', 0, 10, 'p1'),
    segment('b', 10, 20, 'p1'),
    segment('c', 20, 30, 'p2'),
    segment('d', 30, 130, 'p3'),
  ]

  it('放得下时一个不并', () => {
    expect(keys(condense(shots, 4, 30, (entry) => entry.group))).toEqual(['a', 'b', 'c', 'd'])
  })

  it('先按所属分镜并，还窄再并相邻的，宽的不动', () => {
    expect(keys(condense(shots, 2, 30, (entry) => entry.group))).toEqual(['ab', 'c', 'd'])
    expect(keys(condense(shots, 1, 30, (entry) => entry.group))).toEqual(['abc', 'd'])
  })

  it('没有分镜时并相邻的段', () => {
    expect(keys(condense(shots, 1, 30, () => null))).toEqual(['abc', 'd'])
  })

  it('重叠的并成一组写条数', () => {
    const motions = [segment('a', 0, 50), segment('b', 40, 60), segment('c', 200, 220)]
    const clusters = clusterOverlaps(motions, 1, 44)
    expect(keys(clusters)).toEqual(['ab', 'c'])
    expect(clusters[0]).toMatchObject({ from: 0, to: 60 })
  })
})
