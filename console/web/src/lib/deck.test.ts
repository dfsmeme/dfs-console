import { describe, expect, it } from 'vitest'
import {
  DECK_LIMIT,
  type Deck,
  dropDeckSlots,
  EMPTY_DECK,
  keptDrafts,
  mountOrder,
  newOwnerKey,
  projectGroups,
  renewDraftSlot,
  settleDeck,
  slotMatches,
  visitDeck,
} from './deck'

const key = (target: { projectId: string; threadId: string | null }) => target.threadId ?? `new-${target.projectId}`

function visitAll(targets: [string, string | null][], start: Deck = EMPTY_DECK) {
  return targets.reduce(
    (deck, [projectId, threadId]) => visitDeck(deck, { projectId, threadId }, key, DECK_LIMIT, 1000 + deck.next),
    start,
  )
}

describe('留着的会话', () => {
  it('最近用过的在前，切回来时挪到最前、不新建', () => {
    const deck = visitAll([
      ['p1', 'a'],
      ['p1', 'b'],
      ['p2', 'c'],
      ['p1', 'a'],
    ])
    expect(deck.slots.map((slot) => slot.key)).toEqual(['a', 'c', 'b'])
    expect(visitDeck(deck, { projectId: 'p1', threadId: 'a' }, key)).toBe(deck)
  })

  it(`最多留 ${DECK_LIMIT} 个，第 6 个进来时丢掉最久没用的`, () => {
    const deck = visitAll([
      ['p1', 'a'],
      ['p1', 'b'],
      ['p1', 'c'],
      ['p2', 'd'],
      ['p2', 'e'],
      ['p2', 'f'],
    ])
    expect(deck.slots.map((slot) => slot.key)).toEqual(['f', 'e', 'd', 'c', 'b'])
    const back = visitDeck(deck, { projectId: 'p1', threadId: 'a' }, key)
    expect(back.slots.map((slot) => slot.key)).toEqual(['a', 'f', 'e', 'd', 'c'])
    expect(back.slots[0]?.order).toBe(6)
  })

  it('挂的次序只按建的先后，切来切去不变（iframe 不挪位置）', () => {
    const deck = visitAll([
      ['p1', 'a'],
      ['p1', 'b'],
      ['p1', 'a'],
    ])
    expect(mountOrder(deck).map((slot) => slot.key)).toEqual(['a', 'b'])
  })

  it('一个项目只有一个新会话', () => {
    const deck = visitAll([
      ['p1', 'a'],
      ['p1', null],
      ['p2', 'c'],
      ['p1', null],
    ])
    expect(deck.slots.map((slot) => slot.key)).toEqual(['new-p1', 'c', 'a'])
    expect(slotMatches(deck.slots[0] as never, { projectId: 'p2', threadId: null })).toBe(false)
  })

  it('新会话发出第一条消息后还是同一个，归属不变，之后按会话找到它', () => {
    const deck = visitAll([
      ['p1', 'a'],
      ['p1', null],
    ])
    const settled = settleDeck(deck, 'new-p1', 'thr_new')
    expect(settled.slots[0]).toMatchObject({ key: 'new-p1', threadId: 'thr_new' })
    expect(visitDeck(settled, { projectId: 'p1', threadId: 'thr_new' }, key)).toBe(settled)
    expect(settleDeck(settled, 'new-p1', 'thr_other')).toBe(settled)
    const fresh = visitDeck(settled, { projectId: 'p1', threadId: null }, () => 'new-second')
    expect(fresh.slots.map((slot) => slot.key)).toEqual(['new-second', 'new-p1', 'a'])
  })

  it('留着的新会话按开的时候列出它们的项目（后开的在前，切回去不变）；挤出去的、变成会话的不算', () => {
    const deck = visitAll([
      ['p1', null],
      ['p2', 'a'],
      ['p3', null],
      ['p1', 'b'],
    ])
    expect(keptDrafts(deck)).toEqual([
      { key: 'new-p3', projectId: 'p3', openedAt: 1002 },
      { key: 'new-p1', projectId: 'p1', openedAt: 1000 },
    ])
    expect(keptDrafts(visitAll([['p1', null]], deck))).toEqual(keptDrafts(deck))
    const pushed = visitAll(
      [
        ['p2', 'c'],
        ['p2', 'd'],
        ['p2', 'e'],
      ],
      deck,
    )
    expect(keptDrafts(pushed).map((draft) => draft.projectId)).toEqual(['p3'])
    expect(keptDrafts(settleDeck(deck, 'new-p3', 'thr_x')).map((draft) => draft.projectId)).toEqual(['p1'])
  })

  it('删掉的会话、丢掉的新会话从留着的里拿掉，别的挂的次序不变；没有要拿的时原样返回', () => {
    const deck = visitAll([
      ['p1', 'a'],
      ['p1', null],
      ['p2', 'c'],
    ])
    const dropped = dropDeckSlots(deck, (slot) => slot.threadId === 'a')
    expect(dropped.slots.map((slot) => slot.key)).toEqual(['c', 'new-p1'])
    expect(mountOrder(dropped).map((slot) => slot.order)).toEqual([1, 2])
    expect(dropDeckSlots(deck, () => false)).toBe(deck)
  })

  it('正在显示的新会话丢掉后换成同一个项目的空的新会话：新的归属、排在最前', () => {
    const deck = visitAll([
      ['p1', 'a'],
      ['p1', null],
    ])
    const renewed = renewDraftSlot(deck, 'new-p1', () => 'new-fresh', 5000)
    expect(renewed.slots.map((slot) => slot.key)).toEqual(['new-fresh', 'a'])
    expect(renewed.slots[0]).toMatchObject({
      projectId: 'p1',
      threadId: null,
      order: deck.next,
      openedAt: 5000,
    })
    expect(renewed.next).toBe(deck.next + 1)
    expect(renewDraftSlot(deck, 'a', () => 'x')).toBe(deck)
  })

  it('新的归属只用字母、数字和连字符', () => {
    expect(newOwnerKey()).toMatch(/^new-[a-z0-9]{16}$/)
    expect(newOwnerKey()).not.toBe(newOwnerKey())
  })
})

describe('按项目挂工作面板', () => {
  it('同一项目的会话归到一组，组按先挂的排；每组记着最近显示的会话', () => {
    const deck = visitAll([
      ['p1', 'a'],
      ['p2', 'c'],
      ['p1', 'b'],
      ['p1', null],
      ['p2', 'c'],
    ])
    const groups = projectGroups(deck)
    expect(groups.map((group) => group.projectId)).toEqual(['p1', 'p2'])
    expect(groups[0]?.slots.map((slot) => slot.key)).toEqual(['a', 'b', 'new-p1'])
    expect(groups[0]?.recent).toBe('new-p1')
    expect(groups[1]?.recent).toBe('c')
  })
})
