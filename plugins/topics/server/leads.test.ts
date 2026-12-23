import { describe, expect, it, vi } from 'vitest'
import { COLLECT_HOUR, Collector, DAILY_ATTEMPTS, dayOf, nextCollect, RETRY_MS, readFeed } from './collector.ts'
import type { Screener } from './screening.ts'
import { readScreened, screenPrompt } from './screening.ts'
import { entry, NOW, store } from './testing.ts'

const recommend: Screener = async (leads) => ({
  ok: true,
  results: leads.map((lead) => ({
    id: lead.id,
    recommend: !lead.title.includes('招聘'),
    reason: '新功能有实测价值',
    angle: '对比上一版',
    sameAs: null,
  })),
})

function feeds(names: string[], screen: Screener = recommend) {
  const all = store()
  const sources = names.map((name) => all.leads.addSource(name, `https://${name}.example/feed`))
  const pages = new Map<string, () => ReturnType<typeof entry>[]>()
  const collector = new Collector({
    leads: all.leads,
    screen,
    now: () => all.clock.now,
    read: async (url) => pages.get(new URL(url).hostname.split('.')[0] ?? '')?.() ?? [],
  })
  return { ...all, sources, pages, collector }
}

describe('采集和初筛', () => {
  it('不同来源的同一条只留一份，来源都记下，再采一次不重复', async () => {
    const { leads, pages, collector } = feeds(['a', 'b'])
    pages.set('a', () => [
      entry('Codex 支持录制操作流程', 'https://x.example/1?utm_source=a'),
      entry('招聘启事', 'https://x.example/2'),
    ])
    pages.set('b', () => [
      entry('Codex 支持录制操作流程', 'https://y.example/other'),
      entry('换了标题的转载', 'https://www.x.example/1/'),
    ])
    collector.collect(true)
    await collector.done
    const [first, second] = leads.list().sort((a, b) => a.title.localeCompare(b.title))
    expect(leads.list()).toHaveLength(2)
    expect(first).toMatchObject({
      verdict: 'recommended',
      reason: '新功能有实测价值',
      angle: '对比上一版',
      state: 'new',
    })
    expect(first?.sources.map((source) => source.name).sort()).toEqual(['a', 'b'])
    expect(second?.verdict).toBe('filtered')
    expect(leads.lastRun()).toMatchObject({ added: 2, repeated: 1, failedSources: 0, screenError: null })
    collector.collect(true)
    await collector.done
    expect(leads.list()).toHaveLength(2)
    expect(leads.lastRun()).toMatchObject({ added: 2, repeated: 1 })
  })

  it('初筛认出换了说法的同一条，跳过的不再出现', async () => {
    const { leads, pages, collector } = feeds(['a'], async (waiting, known) => ({
      ok: true,
      results: waiting.map((lead) => ({
        id: lead.id,
        recommend: true,
        reason: '理由',
        angle: '角度',
        sameAs: known[0]?.id ?? null,
      })),
    }))
    pages.set('a', () => [entry('Gemini 新模型上线', 'https://x.example/1')])
    collector.collect(true)
    await collector.done
    const lead = leads.list()[0]
    expect(leads.skip(lead?.id ?? '', true)).toBe(true)
    pages.set('a', () => [entry('谷歌发布下一代 Gemini', 'https://x.example/2')])
    collector.collect(true)
    await collector.done
    expect(leads.list()).toHaveLength(1)
    expect(leads.list()[0]).toMatchObject({ id: lead?.id, state: 'skipped' })
  })

  it('一个来源失败不影响别的，初筛失败的留着下次补', async () => {
    const screen = vi.fn<Screener>(async () => ({ ok: false, error: 'Codex 没有登录' }))
    const { leads, pages, collector } = feeds(['a', 'b'], screen)
    pages.set('a', () => [entry('可用的消息来源条目', 'https://x.example/1')])
    pages.set('b', () => {
      throw new Error('连不上')
    })
    collector.collect(true)
    await collector.done
    expect(leads.list()[0]?.verdict).toBe('pending')
    expect(leads.unscreenedCount()).toBe(1)
    expect(leads.sources().find((source) => source.name === 'b')?.error).toBe('连不上')
    expect(leads.lastRun()).toMatchObject({ failedSources: 1, screenError: 'Codex 没有登录' })
    screen.mockImplementation(recommend)
    pages.set('b', () => [])
    collector.collect(true)
    await collector.done
    expect(leads.list()[0]?.verdict).toBe('recommended')
    expect(leads.lastRun()).toMatchObject({ failedSources: 0, screenError: null, added: 1 })
  })

  it('没有人在场时不初筛也不算失败，打开线索时补上', async () => {
    const screen = vi.fn<Screener>(async (leads, known, attended) =>
      attended ? recommend(leads, known, attended) : { ok: false, error: null },
    )
    const { leads, pages, collector, clock } = feeds(['a'], screen)
    pages.set('a', () => [entry('可用的消息来源条目', 'https://x.example/1')])
    clock.now = NOW
    collector.daily()
    await collector.done
    expect(leads.unscreenedCount()).toBe(1)
    expect(leads.lastRun()).toMatchObject({ added: 1, screenError: null })
    expect(collector.daily()).toBe(nextCollect(NOW))
    expect(collector.screen()).toBe(true)
    await collector.done
    expect(leads.list()[0]?.verdict).toBe('recommended')
    expect(leads.lastRun()).toMatchObject({ added: 1, screenError: null })
  })

  it('只留近几天的，过期的不进', async () => {
    const { leads, pages, collector } = feeds(['a'])
    pages.set('a', () => [entry('很久以前的旧闻一则', 'https://x.example/1', NOW - 30 * 24 * 3_600_000)])
    collector.collect(true)
    await collector.done
    expect(leads.list()).toEqual([])
  })

  it('每天早上采一次，失败隔一小时再试，有次数上限', async () => {
    const { leads, pages, collector, clock } = feeds(['a'])
    const early = new Date(NOW).setHours(COLLECT_HOUR - 1, 0, 0, 0)
    clock.now = early
    expect(collector.daily()).toBe(early + 3_600_000)
    expect(collector.running).toBe(false)
    clock.now = NOW
    collector.daily()
    expect(collector.running).toBe(true)
    await collector.done
    expect(collector.daily()).toBe(nextCollect(NOW))
    expect(dayOf(nextCollect(NOW))).toBe('2026-12-24')
    clock.now = nextCollect(NOW)
    pages.set('a', () => {
      throw new Error('连不上')
    })
    for (let attempt = 1; attempt <= DAILY_ATTEMPTS; attempt += 1) {
      collector.daily()
      expect(collector.running).toBe(true)
      await collector.done
      if (attempt < DAILY_ATTEMPTS) expect(collector.daily()).toBe(clock.now + RETRY_MS)
      expect(collector.running).toBe(false)
      clock.now += RETRY_MS
    }
    expect(collector.daily()).toBe(nextCollect(clock.now))
    expect(leads.run('2026-12-24')?.attempts).toBe(DAILY_ATTEMPTS)
  })

  it('先采集后初筛，两步分开报', async () => {
    const stages: (string | null)[] = []
    const { leads, pages, collector } = feeds(['a'], async (waiting, known, attended) => {
      stages.push(collector.stage)
      return recommend(waiting, known, attended)
    })
    pages.set('a', () => {
      stages.push(collector.stage)
      return [entry('可用的消息来源条目', 'https://x.example/1')]
    })
    expect(leads.lastRun(collector.stage)).toBeNull()
    collector.collect(true)
    await collector.done
    expect(stages).toEqual(['collecting', 'screening'])
    expect(leads.lastRun(collector.stage)?.stage).toBeNull()
  })

  it('凌晨手动采过几次，早上照样自动采', async () => {
    const { leads, collector, clock } = feeds(['a'])
    clock.now = new Date(NOW).setHours(1, 0, 0, 0)
    for (let time = 0; time < DAILY_ATTEMPTS; time += 1) {
      collector.collect(true)
      await collector.done
    }
    clock.now = NOW
    collector.daily()
    expect(collector.running).toBe(true)
    await collector.done
    expect(leads.run(dayOf(NOW))?.attempts).toBe(1)
  })

  it('采到一半重启，当天接着采', async () => {
    const { leads, pages, collector, clock } = feeds(['a'])
    pages.set('a', () => [entry('可用的消息来源条目', 'https://x.example/1')])
    leads.saveRun({
      day: dayOf(NOW),
      startedAt: NOW - 60_000,
      finishedAt: null,
      attempts: 1,
      added: 0,
      repeated: 0,
      failedSources: 0,
      screenError: null,
    })
    clock.now = NOW
    collector.daily()
    await collector.done
    expect(leads.lastRun()).toMatchObject({ added: 1, finishedAt: NOW })
    expect(collector.daily()).toBe(nextCollect(NOW))
  })

  it('没有启用信息源时不采', () => {
    const { leads, clock } = store()
    const collector = new Collector({ leads, screen: recommend, now: () => clock.now })
    expect(leads.sources().every((source) => source.preset && !source.enabled)).toBe(true)
    expect(collector.daily()).toBe(NOW + RETRY_MS)
    expect(collector.running).toBe(false)
  })

  it('初筛答复里不认识的、没理由的不收', () => {
    const { leads } = feeds(['a'])
    const source = leads.sources().find((each) => each.name === 'a')
    leads.add(source ?? { id: '', name: '' }, [
      entry('第一条完整的线索标题', 'https://x.example/1'),
      entry('第二条完整的线索标题', 'https://x.example/2'),
    ])
    const waiting = leads.unscreened(10)
    const [a, b] = waiting
    const row = { recommend: true, reason: '理由', angle: '角度', sameAs: null }
    const read = readScreened(
      {
        results: [
          { ...row, id: a?.id },
          { ...row, id: 'led_x' },
          { ...row, id: b?.id, reason: ' ' },
        ],
      },
      waiting,
      [],
    )
    expect(read?.map((result) => result.id)).toEqual([a?.id])
    expect(readScreened({ results: 'x' }, waiting, [])).toBeNull()
    expect(screenPrompt(waiting, [])).toContain('第一条完整的线索标题')
  })

  it('读信息源时不接受出错的、过大的和不是信息源的', async () => {
    const reply =
      (body: string, status = 200) =>
      async () =>
        new Response(body, { status })
    await expect(readFeed('https://a.example', reply('', 503))).rejects.toThrow('503')
    await expect(readFeed('https://a.example', reply('<html></html>'))).rejects.toThrow()
    await expect(readFeed('https://a.example', reply(`<rss>${'x'.repeat(9 * 1024 * 1024)}`))).rejects.toThrow()
    await expect(readFeed('https://a.example', reply('<rss></rss>'))).resolves.toEqual([])
  })
})
