import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { watchThumb } from './watch-thumb'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const pending = (seconds: number) => new Response('{}', { status: 202, headers: { 'retry-after': String(seconds) } })

function watched(answers: (() => Response)[]) {
  const asked = vi.fn(async () => {
    const next = answers.shift()
    if (!next) throw new Error('多问了一次')
    return next()
  })
  vi.stubGlobal('fetch', asked)
  const seen: string[] = []
  const stop = watchThumb('thumb', { live: () => seen.push('实时'), image: () => seen.push('截图') })
  return { asked, seen, stop }
}

it('还没好时按 Retry-After 再问，好了换成截图就停', async () => {
  const { asked, seen } = watched([() => pending(5), () => new Response('图')])
  await vi.advanceTimersByTimeAsync(4900)
  expect([asked.mock.calls.length, seen]).toEqual([1, ['实时']])
  await vi.advanceTimersByTimeAsync(200)
  expect(seen).toEqual(['实时', '截图'])
  await vi.advanceTimersByTimeAsync(600_000)
  expect(asked).toHaveBeenCalledTimes(2)
})

it('服务出错、断网时先显示实时画面稿，越隔越久地再问，好了照样换', async () => {
  const { seen } = watched([
    () => new Response('', { status: 502 }),
    () => {
      throw new TypeError('Failed to fetch')
    },
    () => pending(1),
    () => new Response('图'),
  ])
  await vi.advanceTimersByTimeAsync(3000)
  expect(seen).toEqual(['实时', '实时'])
  await vi.advanceTimersByTimeAsync(5900)
  expect(seen).toHaveLength(2)
  await vi.advanceTimersByTimeAsync(1200)
  expect(seen.at(-1)).toBe('截图')
})

it('回 204、401 不再问；离开以后也不再问', async () => {
  for (const status of [204, 401]) {
    const { asked, seen } = watched([() => new Response(null, { status })])
    await vi.advanceTimersByTimeAsync(600_000)
    expect([asked.mock.calls.length, seen]).toEqual([1, ['实时']])
  }
  const { asked, stop } = watched([() => pending(1)])
  await vi.advanceTimersByTimeAsync(100)
  stop()
  await vi.advanceTimersByTimeAsync(600_000)
  expect(asked).toHaveBeenCalledTimes(1)
})
