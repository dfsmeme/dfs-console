import { describe, expect, it } from 'vitest'
import { PANEL_TOOLS, type PanelProjectAccess, type PanelProjects } from '../../../shared/codex-panel'
import { Listing, widened } from './listing'

const READ = { scope: 'read', library: false } as const
const EDIT = { scope: 'edit', library: false } as const
const reply = (a: PanelProjectAccess | null, b: PanelProjectAccess | null = null, thread = 't'): PanelProjects => ({
  projects: [
    { id: 'a', name: 'A', access: a },
    { id: 'b', name: 'B', access: b },
  ],
  thread,
  grants: true,
})

function setup() {
  const waiting: { name: string; answer: (next: PanelProjects) => void; fail: (error: Error) => void }[] = []
  const listing = new Listing({
    call: <T>(name: string) =>
      new Promise<T>((resolve, fail) =>
        waiting.push({ name, answer: resolve as unknown as (next: PanelProjects) => void, fail }),
      ),
  })
  const refresh = async (next: PanelProjects) => {
    const done = listing.refresh()
    waiting.pop()?.answer(next)
    await done
  }
  const access = (id: string) => listing.now().projects.find((project) => project.id === id)?.access
  return { listing, waiting, refresh, access }
}

describe('Codex 面板的授权', () => {
  it('权限变大或包括整个素材库才算放开', () => {
    expect(widened(null, READ)).toBe(true)
    expect(widened(READ, EDIT)).toBe(true)
    expect(widened(EDIT, { ...EDIT, library: true })).toBe(true)
    expect(widened(EDIT, { ...EDIT })).toBe(false)
    expect(widened(EDIT, READ)).toBe(false)
    expect(widened(EDIT, null)).toBe(false)
  })

  it('只有这个项目的权限真的放开才计数，第一次读到、没变、收回都不算', async () => {
    const { listing, refresh } = setup()
    await refresh(reply(null, EDIT))
    await refresh(reply(null, EDIT))
    const refused = listing.now().gains
    expect(refused).toEqual({})
    await refresh(reply(null, null))
    expect(listing.now().gains).toBe(refused)
    await refresh(reply(null, EDIT))
    expect(listing.now().gains).toEqual({ b: 1 })
    await refresh(reply(EDIT, EDIT))
    expect(listing.now().gains).toEqual({ a: 1, b: 1 })
    await refresh(reply(null, EDIT))
    await refresh(reply(EDIT, EDIT))
    expect(listing.now().gains).toEqual({ a: 2, b: 1 })
  })

  it('收回之前发出的读取晚到时不采用，不会又显示成已授权', async () => {
    const { listing, waiting, refresh, access } = setup()
    await refresh(reply(EDIT))
    const late = listing.refresh()
    const revoke = listing.change('a', null, false)
    const during = listing.refresh()
    expect(waiting.map(({ name }) => name)).toEqual([PANEL_TOOLS.projects, PANEL_TOOLS.access, PANEL_TOOLS.projects])
    waiting[1]?.answer(reply(null))
    await revoke
    waiting[0]?.answer(reply(EDIT))
    waiting[2]?.answer(reply(EDIT))
    await Promise.all([late, during])
    expect(access('a')).toBeNull()
    expect(listing.now().gains).toEqual({})
  })

  it('等确认时换了对话，旧对话的结果不采用；拒绝时授权不变', async () => {
    const { listing, waiting, refresh, access } = setup()
    await refresh(reply(null))
    const grant = listing.change('a', 'edit', false)
    const seen = listing.see('u')
    waiting[1]?.answer(reply(null, null, 'u'))
    await seen
    waiting[0]?.answer(reply(EDIT))
    await grant
    expect([listing.thread, access('a')]).toEqual(['u', null])
    const refused = listing.change('a', 'edit', false)
    waiting[2]?.fail(new Error('没有得到你的确认'))
    await expect(refused).rejects.toThrow('没有得到你的确认')
    expect([access('a'), listing.now().gains]).toEqual([null, {}])
  })
})
