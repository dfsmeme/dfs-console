import { afterEach, expect, it, vi } from 'vitest'
import { toastManager } from '../components/ui/toast'
import { showComposedToast } from './composed-toast'
import { composeInHost } from './host'

vi.mock('../components/ui/toast', () => ({ toastManager: { add: vi.fn() } }))
vi.mock('./host', () => ({ embedded: true, composeInHost: vi.fn() }))
vi.mock('./composed-toast', () => ({ showComposedToast: vi.fn() }))

afterEach(() => {
  vi.unstubAllGlobals()
})

it('本地的成功提示开关不传给宿主，引用失败时仍提示', async () => {
  vi.stubGlobal('window', { location: { search: '' } })
  const { compose } = await import('./compose')
  const card = { ok: true, title: '分镜', text: 'p1' } as const
  const extra = { handoff: 'panel-p1' }
  expect(await compose(card, { ...extra, showToast: false })).toBe(true)
  expect(composeInHost).toHaveBeenCalledWith({ title: '分镜', text: 'p1', ...extra })
  expect(showComposedToast).not.toHaveBeenCalled()
  expect(await compose(card, extra)).toBe(true)
  expect(showComposedToast).toHaveBeenCalledWith(extra.handoff)
  vi.mocked(composeInHost).mockRejectedValueOnce(new Error('卡片已满'))
  expect(await compose(card, { ...extra, showToast: false })).toBe(false)
  expect(toastManager.add).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', description: '卡片已满' }))
})
