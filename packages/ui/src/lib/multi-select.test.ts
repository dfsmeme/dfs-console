import { describe, expect, it } from 'vitest'
import { membershipChange, membershipOf } from '../components/collection-dialogs'
import { layoutOf } from '../components/library-frame'
import { foldedItems } from '../components/library-nav'
import {
  addedPicks,
  allPicked,
  pickGesture,
  rangeBetween,
  refreshedPicks,
  toggledPick,
  withoutPicks,
} from './multi-select'

const plain = { ctrlKey: false, metaKey: false, shiftKey: false }
const [a, b, c] = ['a', 'b', 'c'].map((id) => ({ id })) as [{ id: string }, { id: string }, { id: string }]

describe('多选', () => {
  it('没进多选时点是打开，按着 Ctrl 或 ⌘ 点才选；进了以后点是选，Shift 点是连选', () => {
    expect(pickGesture(plain, false)).toBe('open')
    expect(pickGesture({ ...plain, shiftKey: true }, false)).toBe('open')
    expect(pickGesture({ ...plain, ctrlKey: true }, false)).toBe('toggle')
    expect(pickGesture({ ...plain, metaKey: true }, false)).toBe('toggle')
    expect(pickGesture(plain, true)).toBe('toggle')
    expect(pickGesture({ ...plain, shiftKey: true }, true)).toBe('range')
  })

  it('连选两头都算，反着选也行；起点不在列表里时只选点的那个', () => {
    expect(rangeBetween(['a', 'b', 'c', 'd'], 'b', 'd')).toEqual(['b', 'c', 'd'])
    expect(rangeBetween(['a', 'b', 'c', 'd'], 'c', 'a')).toEqual(['a', 'b', 'c'])
    expect(rangeBetween(['a', 'b'], 'gone', 'b')).toEqual(['b'])
    expect(rangeBetween(['a', 'b'], null, 'a')).toEqual(['a'])
    expect(rangeBetween(['a', 'b'], 'a', 'gone')).toEqual([])
  })

  it('换了列表，选中的留着；全选是把列着的加进来', () => {
    const picked = toggledPick(new Map(), a)
    const more = addedPicks(picked, [b, c])
    expect([...more.keys()]).toEqual(['a', 'b', 'c'])
    expect(allPicked(more, [b, c])).toBe(true)
    expect(allPicked(picked, [a, b])).toBe(false)
    expect(allPicked(picked, [])).toBe(false)
    expect([...withoutPicks(more, new Set(['b'])).keys()]).toEqual(['a', 'c'])
    expect([...toggledPick(more, a).keys()]).toEqual(['b', 'c'])
  })

  it('列表里换了新的内容，选中的跟着换；没变时还是同一份', () => {
    const picked = addedPicks(new Map(), [a, b])
    const renamed = { id: 'a' }
    expect(refreshedPicks(picked, [renamed, c]).get('a')).toBe(renamed)
    expect(refreshedPicks(picked, [a, c])).toBe(picked)
  })
})

describe('加入合集的勾选', () => {
  it('只有动过的才加、才移出；一部分在里面的不动就照旧', () => {
    const before = new Map([
      ['all', membershipOf(3, 3)],
      ['some', membershipOf(1, 3)],
      ['none', membershipOf(0, 3)],
    ])
    expect(membershipChange(before, before, ' ')).toEqual({ add: [], remove: [], create: null })
    const now = new Map(before).set('all', 'none').set('none', 'all')
    expect(membershipChange(before, now, ' 海边 ')).toEqual({ add: ['none'], remove: ['all'], create: '海边' })
    expect(membershipChange(before, new Map(before).set('some', 'none'), '').remove).toEqual(['some'])
  })
})

describe('左栏和三栏', () => {
  it('项目多了先列几个，选着的那个一直看得到；只多一个时不收', () => {
    const items = [1, 2, 3, 4, 5]
    expect(foldedItems(items, 3, () => false)).toEqual([1, 2, 3])
    expect(foldedItems(items, 3, (item) => item === 5)).toEqual([1, 2, 3, 5])
    expect(foldedItems(items, 4, () => false)).toEqual(items)
  })

  it('窄了左栏和右栏收进抽屉', () => {
    expect(layoutOf(1380)).toEqual({ nav: true, side: true })
    expect(layoutOf(810)).toEqual({ nav: false, side: false })
  })
})
