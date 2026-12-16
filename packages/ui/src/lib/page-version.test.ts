import { describe, expect, it } from 'vitest'
import {
  carriedHeaders,
  isGuardedWrite,
  keepUnsaved,
  keepUnsavedHere,
  onMaintenance,
  onStalePage,
  pageApi,
  registerUnsaved,
  setPageApi,
  stampHeaders,
  watchStale,
} from './page-version'

const ORIGIN = 'https://console.test'

describe('page version', () => {
  it('stamps only same-origin writes to an api', () => {
    expect(isGuardedWrite('POST', new URL(`${ORIGIN}/api/threads`), ORIGIN)).toBe(true)
    expect(isGuardedWrite('delete', new URL(`${ORIGIN}/p/plugins/editor/api/clip`), ORIGIN)).toBe(true)
    expect(isGuardedWrite('GET', new URL(`${ORIGIN}/api/threads`), ORIGIN)).toBe(false)
    expect(isGuardedWrite('POST', new URL(`${ORIGIN}/pair`), ORIGIN)).toBe(false)
    expect(isGuardedWrite('POST', new URL('https://other.test/api/x'), ORIGIN)).toBe(false)
  })

  it('keeps the first versions it was given and stamps them with a fresh write id', () => {
    setPageApi({ console: 1 })
    setPageApi({ console: 2, assets: 3 })
    expect(pageApi()).toEqual({ console: 1, assets: 3 })
    const first = stampHeaders({ 'content-type': 'application/json' })
    const second = stampHeaders(undefined)
    expect(first.get('x-dfs-page-api')).toBe('console=1;assets=3')
    expect(first.get('content-type')).toBe('application/json')
    expect(first.get('x-dfs-write-id')).not.toBe(second.get('x-dfs-write-id'))
    expect(stampHeaders(first).get('x-dfs-write-id')).toBe(first.get('x-dfs-write-id'))
    expect(carriedHeaders(first)).toEqual({
      'x-dfs-page-api': 'console=1;assets=3',
      'x-dfs-write-id': first.get('x-dfs-write-id'),
    })
  })

  it('tells listeners once when a reply says the page is stale', async () => {
    let told = 0
    const stop = onStalePage(() => told++)
    const stale = new Response(JSON.stringify({ error: 'x', code: 'stale-page' }), { status: 409 })
    watchStale(stale)
    watchStale(stale)
    watchStale(new Response(JSON.stringify({ error: 'x', code: 'write-done' }), { status: 409 }))
    watchStale(new Response('{}', { status: 200 }))
    await new Promise((resolve) => setTimeout(resolve, 10))
    stop()
    expect(told).toBe(1)
  })

  it('tells maintenance listeners when a write was turned away because the host is updating', async () => {
    let told = 0
    let stale = 0
    const stop = onMaintenance(() => told++)
    const stopStale = onStalePage(() => stale++)
    watchStale(new Response(JSON.stringify({ error: 'x', code: 'maintenance' }), { status: 503 }))
    watchStale(new Response('busy', { status: 503 }))
    await new Promise((resolve) => setTimeout(resolve, 10))
    stop()
    stopStale()
    expect(told).toBe(1)
    expect(stale).toBe(0)
  })

  it('asks every keeper to keep its drafts and counts a failing one as unsaved', async () => {
    const kept: string[] = []
    const clean = registerUnsaved(() => {
      kept.push('clean')
      return false
    })
    expect(keepUnsavedHere()).toBe(false)
    expect(await keepUnsaved()).toBe(false)
    const dirty = registerUnsaved(() => {
      kept.push('dirty')
      return true
    })
    expect(keepUnsavedHere()).toBe(true)
    dirty()
    const broken = registerUnsaved(() => {
      throw new Error('storage full')
    })
    expect(keepUnsavedHere()).toBe(true)
    broken()
    clean()
    expect(keepUnsavedHere()).toBe(false)
    expect(kept).toEqual(['clean', 'clean', 'clean', 'dirty', 'clean'])
  })
})
