import { afterEach, expect, it, vi } from 'vitest'
import { ThreadSelection } from './thread-selection'

afterEach(() => vi.unstubAllGlobals())

it('普通对话移除后异步取卡、切回和刷新都不回流，同名项目、同批其余件和重加的新批不受影响', async () => {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key),
    setItem: (key: string, value: string) => data.set(key, value),
  })
  const files = new ThreadSelection()
  const otherWindow = new ThreadSelection()
  const notify = vi.fn()
  const stop = files.subscribe(notify)
  const fetching = files.snapshot()
  expect(fetching('p1', ['t1'], 'old', 'item')).toBe(true)
  expect(files.remove('p1', 'old', 'item')).toBe(true)
  expect(files.remove('p1', 'old', 'item')).toBe(false)
  expect(fetching('p1', ['t1'], 'old', 'item')).toBe(false)
  expect(notify).toHaveBeenCalledTimes(1)
  stop()
  await files.sync()
  await otherWindow.sync()
  expect(otherWindow.includes('p1', ['t1'], 'old', 'item')).toBe(false)
  const restored = new ThreadSelection()
  await restored.sync()
  expect(restored.includes('p1', ['t1'], 'old', 'item')).toBe(false)
  expect(restored.includes('p1', ['t1'], 'new', 'item')).toBe(true)
  expect(restored.includes('p1', ['t1'], 'old', 'other')).toBe(true)
  expect(restored.includes('p2', ['t1'], 'old', 'item')).toBe(true)
  expect(data.has('dfs-upload-delivered')).toBe(false)
})

it('普通对话先移除再收建批回执，已发布的完成明细等映射，同批只交保留项', () => {
  const files = new ThreadSelection()
  const finish = files.registering('p', 'draft', ['earlier'])
  const attached = files.snapshot()
  expect(attached('p', ['other'], 'new', 'removed')).toBe(true)
  expect(attached('p', ['draft'], 'earlier', 'kept')).toBe(true)
  expect(attached('p', ['draft'], 'new', 'removed')).toBe(false)
  expect(attached('p', ['thread', 'draft'], 'new', 'kept')).toBe(false)
  files.remove('p', 'new', 'removed')
  finish()
  expect(files.includes('p', ['thread', 'draft'], 'new', 'removed')).toBe(false)
  expect(files.includes('p', ['thread', 'draft'], 'new', 'kept')).toBe(true)
})

it('同一会话并行登记，已对上回执的批次不等另一批返回', () => {
  const files = new ThreadSelection()
  const earlier = files.registering('p', 'draft', [])
  const later = files.registering('p', 'draft', [])
  later('second')
  expect(files.includes('p', ['draft'], 'second', 'same')).toBe(true)
  expect(files.includes('p', ['draft'], 'first', 'same')).toBe(false)
  files.remove('p', 'first', 'same')
  earlier('first')
  expect(files.includes('p', ['draft'], 'first', 'same')).toBe(false)
  expect(files.includes('p', ['draft'], 'second', 'same')).toBe(true)
})
