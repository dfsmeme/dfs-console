import { describe, expect, it } from 'vitest'
import { inlineLatinFontFace, loadTheme, lockedPage, renderGatePages } from './gate-page.ts'

describe('只给桌面客户端用的页', () => {
  it('写明内网直连只给客户端、浏览器用 Tailscale 的地址', () => {
    const { clientOnly } = renderGatePages().zh
    expect(clientOnly).toContain('这个地址只给桌面客户端用')
    expect(clientOnly).toContain('已配对的工作台')
    expect(clientOnly).toContain('Tailscale')
  })
})

describe('配对页和需要配对页', () => {
  it('用界面的主题变量和防闪烁脚本，亮色暗色都有', () => {
    const theme = loadTheme()
    expect(theme.css).toMatch(/:root\s*\{[^}]*--background/)
    expect(theme.css).toMatch(/\.dark\s*\{[^}]*--background/)
    expect(theme.script).toContain("classList.add('dark')")
  })

  it('不经 Tailwind 也能用：--alpha() 换成 color-mix，用到的 Tailwind 颜色一并给出', () => {
    const { css } = loadTheme()
    expect(css).not.toContain('--alpha(')
    expect(css).toContain('color-mix(in oklab, var(--color-black) 8%, transparent)')
    expect(css).toMatch(/--color-white:\s*#fff;/)
    for (const [, name] of css.matchAll(/var\((--color-[a-z0-9-]+)\)/g)) {
      expect(css).toMatch(new RegExp(`${name}:`))
    }
  })

  it('Inter 和 Geist Mono 的 latin 子集内联在页面里，不另外请求', () => {
    const { css } = loadTheme()
    expect(css).toContain("font-family: 'Inter Variable'")
    expect(css).toContain("font-family: 'Geist Mono Variable'")
    expect(css).toMatch(/url\(data:font\/woff2;base64,[A-Za-z0-9+/]{1000,}={0,2}\)/)
    expect(css).not.toContain('./files/')
  })

  it('只取 latin 子集那一段', () => {
    const fontCss = `/* x-cyrillic-wght-normal */
@font-face { font-family: 'X'; src: url(./files/x-cyrillic-wght-normal.woff2) format('woff2-variations'); }
/* x-latin-wght-normal */
@font-face { font-family: 'X'; src: url(./files/x-latin-wght-normal.woff2) format('woff2-variations'); }`
    const read: string[] = []
    const face = inlineLatinFontFace(fontCss, (file) => {
      read.push(file)
      return Buffer.from('woff')
    })
    expect(read).toEqual(['files/x-latin-wght-normal.woff2'])
    expect(face).toBe(
      "@font-face { font-family: 'X'; src: url(data:font/woff2;base64,d29mZg==) format('woff2-variations'); }",
    )
  })

  it('照 coss 的空状态排：图标、标题、说明，怎么拿链接放在卡片里；图标是内联的 SVG，不另外请求', () => {
    const { locked, pair, paired } = renderGatePages().zh
    for (const html of [locked, pair, paired]) {
      expect(html).toMatch(/<div class="media[^"]*" aria-hidden="true">.*<svg[^>]*aria-hidden="true"/)
      expect(html).not.toMatch(/<(img|link|script)[^>]+(src|href)="(?!\/"|data:)/)
    }
    expect(locked).toContain('<section class="card" aria-label="获取配对链接">')
    expect(pair).toContain('<div id="failed" hidden><div class="media destructive"')
    expect(paired).toContain('<div class="media success"')
  })

  it('需要配对页写明怎么拿到链接', () => {
    const { locked } = renderGatePages().zh
    expect(locked).toContain('需要配对')
    expect(locked).toContain('pnpm pair')
  })

  it('需要配对页只写当前进来的地址是哪种、给谁用，不列别的地址', () => {
    const pages = renderGatePages()
    const tailnet = lockedPage(pages, 'zh', {
      kind: 'tailnet',
      url: 'https://desk1.example.ts.net/',
      audience: 'browser',
      state: 'ok',
      problem: null,
      peerProblem: null,
    })
    expect(tailnet).toContain('当前地址 <code>https://desk1.example.ts.net/</code>')
    expect(tailnet).toContain('Tailscale · 手机和别的电脑的浏览器用')
    expect(tailnet).not.toContain('127.0.0.1')
    const english = lockedPage(pages, 'en', {
      kind: 'local',
      url: 'http://127.0.0.1:9010',
      audience: 'this-computer',
      state: 'ok',
      problem: null,
      peerProblem: null,
    })
    expect(english).toContain('This computer · Only on this computer')
    const unknown = lockedPage(pages, 'zh', null)
    expect(unknown).not.toContain('当前地址')
    expect(unknown).not.toContain('<!--current-address-->')
  })

  it('已经配对过的页面写明配对过了，链接回工作台，没用掉的码留给别的设备', () => {
    const { paired } = renderGatePages().zh
    expect(paired).toContain('这台设备已配对')
    expect(paired).toContain('<a class="button" href="/">返回工作台</a>')
    expect(paired).toContain('可用于其他设备')
    expect(paired).toContain('history.replaceState')
    expect(paired).not.toContain('/api/pair')
  })

  it('配对页从 # 后面读码，POST 换会话，再从地址栏去掉', () => {
    const { pair } = renderGatePages().zh
    expect(pair).toContain('location.hash')
    expect(pair).toContain("fetch('/api/pair'")
    expect(pair).toContain('res.ok && body.ok')
    expect(pair).toContain('history.replaceState')
  })
})

describe('两种语言的页', () => {
  it('英文页写英文、标 lang="en"，中文页标 lang="zh-CN"', () => {
    const pages = renderGatePages()
    expect(pages.en.locked).toContain('<html lang="en">')
    expect(pages.en.locked).toContain('Pairing required')
    for (const html of [pages.en.locked, pages.en.pair]) {
      expect(html).toContain('"used":"Pairing link or code already used"')
      expect(html).not.toMatch(/[一-鿿]/)
    }
    expect(pages.zh.locked).toContain('<html lang="zh-CN">')
  })

  it('常驻服务的"需要配对"页写 dfs-console pair，不写 pnpm pair', () => {
    const { locked } = renderGatePages(undefined, { resident: true }).zh
    expect(locked).toContain('dfs-console pair')
    expect(locked).not.toContain('pnpm pair')
  })
})
