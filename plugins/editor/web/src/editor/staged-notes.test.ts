import { COMPOSE_TEXT_LIMIT, VIEW_IMAGE_LIMIT } from '@dfs/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  firstSentence,
  imagedNotes,
  parseStaged,
  type StagedNote,
  serializeStaged,
  sortStaged,
  stagedText,
} from './staged-notes'

const composition = { id: 'Main', width: 1080, height: 1920, fps: 30 }
const image = { data: 'AAAA', mimeType: 'image/jpeg' as const }

function note(id: number, frame: number, patch: Partial<StagedNote> = {}): StagedNote {
  return {
    id,
    composition,
    frame,
    where: `第 1 条的第 ${id} 个镜头 1.${id}（镜头 ID s${id}，第 1 条 开场）`,
    short: `镜头 1.${id}`,
    time: `0:0${id}.00（第 ${frame} 帧）`,
    request: `第 ${id} 条意见。后面还有`,
    source: { kind: 'moment' },
    image: null,
    ...patch,
  }
}

describe('暂存的意见', () => {
  it('按时刻排，同一刻按暂存的先后', () => {
    const sorted = sortStaged([note(3, 90), note(1, 30), note(2, 30)])
    expect(sorted.map((item) => item.id)).toEqual([1, 2, 3])
  })

  it('托盘上只写第一句', () => {
    expect(firstSentence('字太小。再大一点')).toBe('字太小')
    expect(firstSentence('换一张图\n第二行')).toBe('换一张图')
    expect(firstSentence('  提前 0.5 秒  ')).toBe('提前 0.5 秒')
  })

  it('存不下截图时只存文字，读回来丢掉坏的', () => {
    const notes = [note(1, 30, { image })]
    expect(parseStaged(serializeStaged(notes, true))[0]?.image).toEqual(image)
    expect(parseStaged(serializeStaged(notes, false))[0]?.image).toBeNull()
    expect(parseStaged('[{"id":1},"x"]')).toEqual([])
    expect(parseStaged('not json')).toEqual([])
    expect(parseStaged(null)).toEqual([])
  })

  it('前 4 条带图', () => {
    const notes = [1, 2, 3, 4, 5, 6].map((id) => note(id, id * 30))
    expect(imagedNotes(notes).map((item) => item.id)).toEqual([1, 2, 3, 4])
    expect(VIEW_IMAGE_LIMIT).toBe(4)
  })

  it('一张卡片写齐每条的位置、时刻、来源和负责人的话', () => {
    const notes = [
      note(1, 30),
      note(2, 75, {
        source: { kind: 'pick', name: '标题「八块腹肌」', at: 'video/index.html:21:5', box: null },
      }),
      note(3, 120, {
        source: { kind: 'clip', title: '视频 a.mp4 · 4.00–6.00 秒', lines: ['- 文件：public 里的 a.mp4'] },
      }),
      note(4, 150, { source: { kind: 'pick', name: '<div.card>', at: null, box: null } }),
      note(5, 180, { request: '这里\n停久一点' }),
    ]
    const result = stagedText(notes, new Set([1, 2, 4]))
    if (!result.ok) throw new Error(result.error)
    expect(result.title).toBe('样片意见 · 5 条')
    const { text } = result
    expect(text.split('\n')[0]).toContain('storyboard-animatic')
    expect(text).toContain('合成：Main')
    expect(text).toContain('1. 第 1 条的第 1 个镜头 1.1（镜头 ID s1，第 1 条 开场），0:01.00（第 30 帧），1.00 秒：')
    expect(text).toContain('   停在这一刻，没有点中画面上的哪一处')
    expect(text).toContain('   点中：标题「八块腹肌」，代码位置 video/index.html:21:5')
    expect(text).toContain('   时间线上的片段：视频 a.mp4 · 4.00–6.00 秒\n   - 文件：public 里的 a.mp4')
    expect(text).toContain('   点中：<div.card>，代码位置没认出来')
    expect(text).toContain('   负责人：这里 停久一点')
    expect(text).toContain('附图：图 1 是第 1 条，图 2 是第 2 条，图 3 是第 4 条；')
    expect(text).toContain('第 3、5 条没有附图，用 grab_frames 的 seconds 按上面的秒数截来看。')
    expect(text.indexOf('1. ')).toBeLessThan(text.indexOf('2. '))
  })

  it('几个合成混在一起时每条写合成', () => {
    const result = stagedText([note(1, 30), note(2, 60, { composition: { ...composition, id: 'Intro' } })], new Set())
    if (!result.ok) throw new Error(result.error)
    expect(result.text).not.toContain('合成：')
    expect(result.text).toContain('（合成 Intro）')
  })

  it('太长时不填，写明分批', () => {
    const result = stagedText([note(1, 30, { request: 'x'.repeat(COMPOSE_TEXT_LIMIT) })], new Set())
    expect(result).toEqual({ ok: false, error: '暂存的意见过长，请删掉几条分批填入' })
  })
})

describe('暂存记在这一页', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  function fakeStorage(limit = Number.POSITIVE_INFINITY) {
    const items = new Map<string, string>()
    return {
      items,
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (value.length > limit) throw new DOMException('full', 'QuotaExceededError')
        items.set(key, value)
      },
      removeItem: (key: string) => {
        items.delete(key)
      },
    }
  }

  async function freshStore(storage: ReturnType<typeof fakeStorage>, pathname = '/projects/p1/plugins/editor/') {
    vi.stubGlobal('window', { location: { pathname } })
    vi.stubGlobal('sessionStorage', storage)
    vi.resetModules()
    return import('./staged-notes')
  }

  const draft = (frame: number) => {
    const { id: _id, ...rest } = note(1, frame)
    return rest
  }

  it('刷新后还在，填入后清掉，别的项目看不到', async () => {
    const storage = fakeStorage()
    const first = await freshStore(storage)
    first.stageNote(draft(90))
    first.stageNote(draft(30))
    expect(first.stagedNotes().map((item) => item.frame)).toEqual([30, 90])

    const reloaded = await freshStore(storage)
    expect(reloaded.stagedNotes().map((item) => item.frame)).toEqual([30, 90])
    expect((await freshStore(storage, '/projects/p2/plugins/editor/')).stagedNotes()).toEqual([])

    const again = await freshStore(storage)
    const [one] = again.stagedNotes()
    if (!one) throw new Error('missing')
    again.removeStaged(one.id)
    expect(again.stagedNotes().map((item) => item.frame)).toEqual([90])
    again.clearStaged(again.stagedNotes().map((item) => item.id))
    expect(storage.items.size).toBe(0)
  })

  it('截图晚到时补上；存不下截图时只存文字，这一页里图还在', async () => {
    const storage = fakeStorage(600)
    const store = await freshStore(storage)
    store.stageNote(draft(30), Promise.resolve({ data: 'B'.repeat(1000), mimeType: 'image/jpeg' }))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(store.stagedNotes()[0]?.image?.data).toHaveLength(1000)
    const reloaded = await freshStore(storage)
    expect(reloaded.stagedNotes()).toHaveLength(1)
    expect(reloaded.stagedNotes()[0]?.image).toBeNull()
  })
})
