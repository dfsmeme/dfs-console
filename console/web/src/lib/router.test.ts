import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

function fakeBrowser() {
  const url = new URL('http://127.0.0.1/t/thr_1?tab=editor')
  const target = new EventTarget()
  const setUrl = (path: string) => {
    const next = new URL(path, url)
    url.pathname = next.pathname
    url.search = next.search
    url.hash = next.hash
  }
  vi.stubGlobal('window', target)
  vi.stubGlobal('location', url)
  vi.stubGlobal('history', {
    state: null,
    pushState: (_state: unknown, _title: string, path: string) => setUrl(path),
    replaceState: (_state: unknown, _title: string, path: string) => setUrl(path),
  })
  return { target, url }
}

describe('打开和写回地址', () => {
  beforeEach(() => vi.resetModules())
  afterEach(() => vi.unstubAllGlobals())

  it('每次打开都算一次，地址和原来一样也算；工作面板自己写回地址不算', async () => {
    const { url } = fakeBrowser()
    const router = await import('./router')
    const start = router.navigationCount()
    router.navigate('/t/thr_1?tab=editor')
    router.navigate('/t/thr_1?tab=editor')
    expect(router.navigationCount()).toBe(start + 2)
    router.rewriteUrl('/t/thr_1?tab=assets')
    expect(router.navigationCount()).toBe(start + 2)
    expect(url.search).toBe('?tab=assets')
    router.navigate('/t/thr_1?tab=assets', { replace: true })
    expect(router.navigationCount()).toBe(start + 3)
  })

  it('浏览器的前进后退也算', async () => {
    const { target } = fakeBrowser()
    const router = await import('./router')
    const start = router.navigationCount()
    target.dispatchEvent(new Event('popstate'))
    expect(router.navigationCount()).toBe(start + 1)
  })

  it('写回的地址和现在一样时不通知', async () => {
    const { target } = fakeBrowser()
    const router = await import('./router')
    let notified = 0
    target.addEventListener('dfs:navigate', () => {
      notified += 1
    })
    router.rewriteUrl('/t/thr_1?tab=editor')
    expect(notified).toBe(0)
    router.rewriteUrl('/t/thr_1?tab=assets')
    expect(notified).toBe(1)
  })
})
