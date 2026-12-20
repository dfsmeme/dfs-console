import { useSidebar } from '@dfs/ui/components/ui/sidebar'
import { type ComponentProps, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SIDEBAR_COLLAPSED_KEY } from '@/lib/layout-prefs'
import { SettingsPage } from '@/pages/settings-page'
import { ShellFrame } from './app-shell'
import type { SidebarActive } from './sidebar'

const shell = vi.hoisted(() => ({ toggle: () => {}, state: '' }))

vi.mock('react', async (load) => {
  const react = await load<typeof import('react')>()
  return {
    ...react,
    useSyncExternalStore: (subscribe: () => () => void, read: () => unknown) =>
      react.useSyncExternalStore(subscribe, read, read),
  }
})
vi.mock('./upload-badge', () => ({
  useUploadsRefresh: () => {},
  MobileUploadsButton: () => null,
  MobileUploadsSheet: () => null,
  SidebarUploads: () => {
    const { toggleSidebar, state } = useSidebar()
    Object.assign(shell, { toggle: toggleSidebar, state })
    return createElement('i', { 'data-uploads': true })
  },
}))

const stored = new Map<string, string>()

function matchesWidth(query: string, width: number) {
  const match = query.match(/\((min|max)-width:\s*([\d.]+)px\)/)
  if (!match) return false
  return match[1] === 'min' ? width >= Number(match[2]) : width <= Number(match[2])
}

function open(path: string, width: number, active: SidebarActive) {
  vi.stubGlobal('location', { pathname: path, search: '', hash: '', origin: 'http://localhost' })
  vi.stubGlobal('window', {
    innerWidth: width,
    matchMedia: (query: string) => ({
      matches: matchesWidth(query, width),
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
  })
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  })
  return renderToStaticMarkup(
    createElement(
      ShellFrame,
      { active, conversation: null } as ComponentProps<typeof ShellFrame>,
      active?.kind === 'settings' ? createElement(SettingsPage) : null,
    ),
  )
}

const tag = (html: string, attr: string) => html.match(new RegExp(`<[^>]*${attr}[^>]*>`))?.[0] ?? ''
const hidden = (element: string) => /class="[^"]*(?<![\w:-])hidden(?![\w-])/.test(element)
const settings: SidebarActive = { kind: 'settings' }

beforeEach(() => stored.clear())
afterEach(() => vi.unstubAllGlobals())

describe('换页', () => {
  it('手机用抽屉，到 768px 才显示侧栏和占位，不做宽度动画', () => {
    expect(open('/', 767, { kind: 'projects' })).not.toContain('data-slot="sidebar-gap"')
    const html = open('/', 768, { kind: 'projects' })
    for (const slot of ['sidebar-gap', 'sidebar-container'])
      expect(tag(html, `data-slot="${slot}"`)).toMatch(/class="(?!.*transition)/)
  })

  it.each([
    ['展开', null, 1440, '1380px', '1140px'],
    ['收起', '1', 1440, '1380px', '1380px'],
    ['手机', null, 390, '100%', '100%'],
  ])('项目栏%s时，藏着的整页和会话按各自显示时的宽度排', (_, collapsed, width, page, workspace) => {
    if (collapsed) stored.set(SIDEBAR_COLLAPSED_KEY, collapsed)
    for (const active of [{ kind: 'projects' }, { kind: 'page', pluginId: 'assets' }, settings] as SidebarActive[]) {
      const frame = tag(open('/', width, active), 'data-slot="sidebar-wrapper"')
      expect(frame).toContain(`--page-width:${page}`)
      expect(frame).toContain(`--workspace-width:${workspace}`)
    }
  })
})

describe('设置页的侧栏', () => {
  it.each([
    ['展开', null, 1440],
    ['收起', '1', 1440],
    ['窄窗自动收起', null, 800],
  ])('项目栏%s时，分类都占着项目栏的位置，正文里没有第二份', (_, collapsed, width) => {
    if (collapsed) stored.set(SIDEBAR_COLLAPSED_KEY, collapsed)
    const html = open('/settings/general', width, settings)
    expect(html).toContain('data-sidebar-state="expanded"')
    expect(html.match(/data-settings-nav/g)).toHaveLength(1)
    expect(html.indexOf('data-settings-nav')).toBeLessThan(html.indexOf('data-main'))
    expect(hidden(tag(html, 'data-project-sidebar'))).toBe(true)
    expect(tag(html, 'data-sidebar-item="settings"')).toContain('aria-current="page"')
    expect(tag(html, 'data-settings-section="general"')).toContain('aria-current="page"')
    expect(html.match(/data-uploads/g)).toHaveLength(1)
  })

  it.each([null, '0', '1'])('在设置页按收起快捷键，不改项目栏记下的 %s', (collapsed) => {
    if (collapsed) stored.set(SIDEBAR_COLLAPSED_KEY, collapsed)
    open('/settings/general', 1440, settings)
    shell.toggle()
    expect(stored.get(SIDEBAR_COLLAPSED_KEY) ?? null).toBe(collapsed)
    open('/', 1440, { kind: 'projects' })
    expect(shell.state).toBe(collapsed === '1' ? 'collapsed' : 'expanded')
    shell.toggle()
    expect(stored.get(SIDEBAR_COLLAPSED_KEY)).toBe(collapsed === '1' ? '0' : '1')
  })

  it('别的页面照旧是项目栏', () => {
    const html = open('/', 1440, { kind: 'projects' })
    expect(hidden(tag(html, 'data-project-sidebar'))).toBe(false)
    expect(html).not.toContain('data-settings-nav')
  })

  it('手机上分类整页列出，进了分区只有返回', () => {
    const list = open('/settings', 390, settings)
    expect(list).toContain('data-settings-nav="list"')
    expect(list).not.toContain('data-settings-sidebar')
    const section = open('/settings/about', 390, settings)
    expect(section).not.toContain('data-settings-nav')
    expect(section).toMatch(/aria-label="(返回设置|Back to settings)"/)
  })
})
