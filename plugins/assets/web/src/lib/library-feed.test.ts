import type { AssetId } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import type { AssetItem, AssetList, AssetProbe, DerivedStatus, LibraryVersion } from '../../../shared/api'
import { type LibraryEvent, LibraryFeed, LibraryFollower, withDerived, withProbe } from './library-feed'

const at = (revision: number, derived = 0, run = 'a'): LibraryVersion => ({ run, revision, derived })
const changed = (revision: number, more: Partial<LibraryEvent> = {}): LibraryEvent => ({
  type: 'library',
  run: 'a',
  revision,
  ...more,
})
const status = (thumbnail: DerivedStatus['thumbnail']): DerivedStatus => ({
  thumbnail,
  waveform: 'none',
  preview: 'none',
  previewProgress: null,
  previewError: null,
})
const probe: AssetProbe = {
  id: 'ast_1' as AssetId,
  kind: 'screen',
  previousKind: 'footage',
  media: 'video',
  duration: 2,
  width: 320,
  height: 180,
  originalPlayable: true,
  derived: status('pending'),
}

function follow() {
  const feed = new LibraryFeed()
  let reloads = 0
  let waiting = false
  const failures: number[] = []
  const follower = new LibraryFollower(
    feed,
    (failed) => {
      if (failed) {
        failures.push(failed)
        return
      }
      reloads += 1
      waiting = true
    },
    () => {
      waiting = false
    },
  )
  const hear = (event: LibraryEvent) => {
    feed.receive(event)
    return follower.receive(event)
  }
  return { feed, follower, hear, failures, reloads: () => reloads, waiting: () => waiting }
}

describe('列表和事件流衔接', () => {
  it('首屏的回复和连上时的版本一致，谁先到都不再取', () => {
    const early = follow()
    const first = early.follower.begin()
    early.hear(changed(4, { derived: 2 }))
    first.loaded(at(4, 2))
    const late = follow()
    late.follower.begin().loaded(at(4, 2))
    late.hear(changed(4, { derived: 2 }))
    expect([early.reloads(), late.reloads()]).toEqual([0, 0])
  })

  it('读列表时库变了、连上前派生状态变了，都再取一次', () => {
    for (const event of [changed(5, { derived: 2 }), changed(4, { derived: 3 })]) {
      const early = follow()
      const first = early.follower.begin()
      early.hear(event)
      first.loaded(at(4, 2))
      const late = follow()
      late.follower.begin().loaded(at(4, 2))
      late.hear(event)
      expect([early.reloads(), late.reloads()]).toEqual([1, 1])
    }
  })

  it('断线重连：没变不取，断线时变过或换了进程就取', () => {
    const { feed, follower, hear, reloads } = follow()
    follower.begin().loaded(at(4, 2))
    hear(changed(4, { derived: 2 }))
    feed.receive({ type: 'derived', id: 'ast_1', derived: status('ready'), seq: 3 })
    hear(changed(4, { derived: 3 }))
    expect(reloads()).toBe(0)
    hear(changed(4, { derived: 5 }))
    expect(reloads()).toBe(1)
    follower.begin().loaded(at(4, 5))
    hear(changed(4, { run: 'b', derived: 5 }))
    expect(reloads()).toBe(2)
    follower.begin().loaded(at(4, 5, 'b'))
    hear(changed(5, { run: 'b' }))
    expect(reloads()).toBe(3)
  })

  it('旧服务不带版本时照旧：每个事件取一次，不会自己循环', () => {
    const { follower, hear, reloads } = follow()
    const first = follower.begin()
    hear({ type: 'library', revision: 0 })
    first.loaded(undefined)
    expect(reloads()).toBe(1)
    follower.begin().loaded(undefined)
    expect(reloads()).toBe(1)
    hear({ type: 'library', revision: 1 })
    expect(reloads()).toBe(2)
  })

  it('读取失败或作废时，中途来的变化不丢，也不反复重试', () => {
    const { follower, hear, reloads } = follow()
    const failing = follower.begin()
    hear(changed(1))
    failing.failed()
    expect(reloads()).toBe(1)
    follower.begin().failed()
    expect(reloads()).toBe(1)
    const old = follower.begin()
    old.cancel()
    const next = follower.begin()
    old.loaded(at(9))
    hear(changed(2))
    next.loaded(at(1))
    expect(reloads()).toBe(2)
  })

  it('连着失败时报出第几次好拉开间隔重试，中途有变化的照变化重取，读成后从头算', () => {
    const { follower, hear, reloads, failures } = follow()
    follower.begin().failed()
    follower.begin().failed()
    const third = follower.begin()
    hear(changed(1))
    third.failed()
    expect([failures, reloads()]).toEqual([[1, 2], 1])
    follower.begin().loaded(at(1))
    follower.begin().failed()
    expect(failures).toEqual([1, 2, 1])
  })

  it('读过一次后换了内容却读取失败，接回时库没变也再取一次', () => {
    const { follower, hear, reloads } = follow()
    follower.begin().loaded(at(4, 2))
    hear(changed(4, { derived: 2 }))
    follower.begin().failed()
    expect(reloads()).toBe(0)
    hear(changed(4, { derived: 2 }))
    expect(reloads()).toBe(1)
  })

  it('接回时断线前的请求还没结果，不等它，迟到的成败都不算', () => {
    for (const settle of ['loaded', 'failed'] as const) {
      const { follower, hear, reloads, waiting } = follow()
      const old = follower.begin()
      hear(changed(4, { derived: 2 }))
      expect(reloads()).toBe(0)
      hear(changed(4, { derived: 2 }))
      expect(waiting()).toBe(true)
      const next = follower.begin()
      old[settle](at(3, 2))
      next.loaded(at(4, 2))
      hear(changed(4, { derived: 2 }))
      expect([reloads(), waiting()]).toEqual([1, false])
    }
  })

  it('首屏的请求挂着、事件连接也没连上过，第一次连上就重取', () => {
    const { feed, follower, hear, waiting } = follow()
    follower.begin()
    feed.lost()
    hear(changed(4, { derived: 2 }))
    expect(waiting()).toBe(true)
  })

  it('旧服务的事件不带版本，看不出是不是刚接回，请求挂着也重取', () => {
    const { follower, hear, waiting } = follow()
    follower.begin()
    hear({ type: 'library', revision: 4 })
    expect(waiting()).toBe(true)
  })

  it('等着重取时又换了条件，或旧请求的回复已够新，不再多取', () => {
    const { follower, hear, waiting } = follow()
    follower.begin().loaded(at(4, 2))
    hear(changed(4, { derived: 2 }))
    const slow = follower.begin()
    hear(changed(4, { derived: 2 }))
    slow.loaded(at(4, 2))
    expect(waiting()).toBe(false)
    follower.begin().failed()
    hear(changed(4, { derived: 2 }))
    expect(waiting()).toBe(true)
    follower.begin()
    expect(waiting()).toBe(false)
  })

  it('探测结果接着当前版本才就地更新，中间缺了就重取', () => {
    const { follower, hear, reloads } = follow()
    follower.begin().loaded(at(4))
    hear(changed(4, { derived: 0 }))
    expect(hear(changed(5, { probe }))).toEqual(probe)
    expect(hear(changed(6, { probe }))).toEqual(probe)
    expect(reloads()).toBe(0)
    expect(hear(changed(8, { probe }))).toBeNull()
    expect(reloads()).toBe(1)
  })

  it('比回复新的派生状态补进去，旧的不盖回来', () => {
    const { feed, hear } = follow()
    hear(changed(1, { derived: 0 }))
    feed.receive({ type: 'derived', id: 'ast_1', derived: status('ready'), seq: 2 })
    const list = { assets: [{ id: 'ast_1', derived: status('running') }] } as AssetList
    expect(withDerived(list, feed.derivedAfter(at(1, 1))).assets[0]?.derived.thumbnail).toBe('ready')
    expect(withDerived(list, feed.derivedAfter(at(1, 2)))).toBe(list)
  })
})

describe('探测结果写进列表', () => {
  const all = { kind: null, show: null, collection: null }
  const list = {
    assets: [{ id: 'ast_1', kind: 'footage', name: '实拍.mp4' } as AssetItem, { id: 'ast_2' } as AssetItem],
    facets: { kinds: { footage: 1, screen: 3 } },
  } as unknown as AssetList

  it('只换这一个，种类的个数跟着改', () => {
    const next = withProbe(list, probe, all)
    expect(next?.assets[0]).toMatchObject({ name: '实拍.mp4', kind: 'screen', duration: 2 })
    expect(next?.assets[0]).not.toHaveProperty('previousKind')
    expect(next?.assets[1]).toBe(list.assets[1])
    expect(next?.facets.kinds).toEqual({ screen: 4 })
  })

  it('种类变了会影响筛选结果，或素材不在列表里时改为重取', () => {
    expect(withProbe(list, probe, { ...all, kind: 'footage' })).toBeNull()
    expect(withProbe(list, probe, { ...all, show: 'unused' })).toBeNull()
    expect(withProbe(list, { ...probe, id: 'ast_9' as AssetId }, all)).toBeNull()
    expect(withProbe(list, { ...probe, previousKind: 'screen' }, { ...all, kind: 'screen' })).not.toBeNull()
  })
})
