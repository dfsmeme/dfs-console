import { PLUGIN_TOKEN_HEADER } from '@dfs/contracts'
import { afterEach, describe, expect, it } from 'vitest'
import { startHttpServer } from '../testing.ts'
import { DAILY_CHECK_MS, DAILY_LONGEST_MS, DAILY_RETRY_MS, DailyPlugins, type DailyPluginsOptions } from './daily.ts'

const closes: (() => unknown)[] = []
afterEach(async () => {
  for (const close of closes.splice(0)) await close()
})

async function setup(nextAt: () => number | null) {
  const asked: string[] = []
  const served = await startHttpServer((req, res) => {
    asked.push(`${req.method} ${req.url} ${req.headers[PLUGIN_TOKEN_HEADER]}`)
    const at = nextAt()
    if (at === null) res.writeHead(500).end()
    else res.end(JSON.stringify({ nextAt: at }))
  })
  closes.push(() => served.close())
  const clock = { now: 1_000_000, paused: false, starts: 0 }
  const plugin = (id: string, daily?: string) => ({ manifest: { id, scope: 'global', daily } }) as never
  const plugins = [plugin('topics', 'api/daily'), plugin('assets')]
  const host = {
    plugins,
    globalPlugins: plugins,
    ensureStarted: async (_project: string | null, _id: string) => {
      clock.starts += 1
      return { state: 'running' } as never
    },
    acquire: () => ({ token: 'secret', port: Number(new URL(served.origin).port) }),
  } as DailyPluginsOptions['host']
  const daily = new DailyPlugins({ host, now: () => clock.now, paused: () => clock.paused })
  return { asked, clock, daily }
}

describe('每天叫一次插件', () => {
  it('没到约好的时间不叫，到了再叫，没声明的不叫', async () => {
    const { asked, clock, daily } = await setup(() => 1_000_000 + 3_600_000)
    await daily.tick()
    expect(asked).toEqual(['POST /plugins/topics/api/daily secret'])
    clock.now += 3_599_000
    await daily.tick()
    expect(asked).toHaveLength(1)
    clock.now += 1000
    await daily.tick()
    expect(asked).toHaveLength(2)
    expect(clock.starts).toBe(2)
  })

  it('没答好隔十分钟再叫，约得太近、太远的都有边界', async () => {
    let next: number | null = null
    const { asked, clock, daily } = await setup(() => next)
    await daily.tick()
    clock.now += DAILY_RETRY_MS - 1
    await daily.tick()
    expect(asked).toHaveLength(1)
    clock.now += 1
    next = 0
    await daily.tick()
    clock.now += DAILY_CHECK_MS - 1
    await daily.tick()
    expect(asked).toHaveLength(2)
    clock.now += 1
    next = clock.now + 30 * DAILY_LONGEST_MS
    await daily.tick()
    clock.now += DAILY_LONGEST_MS
    await daily.tick()
    expect(asked).toHaveLength(4)
  })

  it('换版维护时不叫，电脑时间往回调了也会再叫', async () => {
    const { asked, clock, daily } = await setup(() => 1_000_000 + 3_600_000)
    clock.paused = true
    await daily.tick()
    expect(asked).toEqual([])
    clock.paused = false
    await daily.tick()
    clock.now -= 5 * DAILY_LONGEST_MS
    await daily.tick()
    expect(asked).toHaveLength(2)
  })
})
