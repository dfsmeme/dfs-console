import { parseFrameRef } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import {
  cleanFrameHtml,
  frameChanges,
  frameDocument,
  frameRefs,
  replaceFrameRef,
  setFrameImage,
  setFrameText,
} from './frame-html.ts'

const ASSET = 'ast_01ARYZ6S41TSV4RRFFQ69G5FAA'
const clean = (html: string) => cleanFrameHtml(html).html

describe('清洗画面稿', () => {
  it('脚本、事件属性、会跑别的内容的标签去掉，写明去掉了什么', () => {
    const result = cleanFrameHtml(
      '<div onclick="x()">字<script>alert(1)</script><img src="x" onerror="alert(1)"></div><iframe src="a"></iframe><link rel=stylesheet href=//x><meta http-equiv=refresh content=0><svg><script>1</script><animate/><foreignObject><p>x</p></foreignObject><circle r="3" onload="x()"/></svg>',
    )
    expect(result.html).toBe('<div>字<img></div><svg><circle r="3"></circle></svg>')
    expect(result.removed).toEqual(
      expect.arrayContaining([
        '事件属性 onclick',
        '<script>（2 处）',
        'img 的地址 x',
        '事件属性 onerror',
        '<iframe>',
        '<link>',
        '<meta>',
      ]),
    )
  })

  it('只留认得的素材地址，外链、data:、javascript:、跑出项目的路径都去掉', () => {
    const result = cleanFrameHtml(
      [
        `<img src="asset:${ASSET}#t=2">`,
        '<img src="project:素材/图 1.png">',
        '<img src="https://evil.example/a.png">',
        '<img src="project:../../etc/a.png">',
        '<img src="/projects/other/plugins/storyboard/api/media/file?p=a.png">',
        '<img src="data:image/svg+xml,<svg/>">',
        '<img srcset="https://evil.example/a.png 2x">',
        '<a href="javascript:alert(1)">x</a>',
        '<svg><use href="#a"/><use href="https://evil.example/#a"/><image href="material:m1"/></svg>',
      ].join(''),
    )
    expect(result.html).toBe(
      `<img src="asset:${ASSET}#t=2"><img src="project:素材/图%201.png"><img><img><img><img><img><a>x</a><svg><use href="#a"></use><use></use><image href="material:m1"></image></svg>`,
    )
  })

  it('样式里的外链、@import、写了一半的 url、image-set、转义过的都去掉', () => {
    const css = [
      '@import url(https://evil.example/a.css);',
      'a{background:url(https://evil.example/a.png)}',
      'b{background:URL( "//evil.example/b.png" )}',
      'c{background:\\75 rl(https://evil.example/c.png)}',
      'd{background:image-set("https://evil.example/d.png" 1x)}',
      `e{background:url("asset:${ASSET}") center/cover}`,
      '@font-face{font-family:x;src:url(project:fonts/x.woff2)}',
      'f{background:url(https://evil.example/f.png',
    ].join('\n')
    const { html } = cleanFrameHtml(`<style>${css}</style><p style="background:url(http://evil.example/p.png">x</p>`)
    expect(html).not.toContain('@import')
    expect(html).not.toMatch(/url\(\s*["']?(?!asset:|project:)/i)
    expect(html).not.toContain('image-set')
    expect(html).toContain(`url(asset:${ASSET}) center/cover`)
    expect(html).toContain('url(project:fonts/x.woff2)')
  })

  it('去掉一截以后拼不出新的标签', () => {
    const { html } = cleanFrameHtml('<style>a{}</sty@import x;le><img src=x onerror=alert(1)></style>')
    expect(html.indexOf('</style')).toBe(html.length - '</style>'.length)
    const joined = cleanFrameHtml('<style>a{content:"<@import x;/style><img src=x onerror=alert(1)>"}</style>').html
    expect(joined.indexOf('</style')).toBe(joined.length - '</style>'.length)
    expect(clean('<svg><style><img src=x onerror=alert(1)></style></svg>')).not.toContain('onerror')
    expect(clean('<math><mtext><table><mglyph><style><!--</style><img src onerror=alert(1)>')).not.toContain('onerror')
    expect(clean('<noscript><p title="</noscript><img src=x onerror=alert(1)>">')).not.toContain('onerror')
  })

  it('洗过的再洗不变，正文里的字、中文的转义照留', () => {
    const html = clean(
      '<style>a::before{content:"\\4E2D文 // https://x"}</style><div class="a" data-name="大字" style="left:1px">5.5 &lt; 6</div>',
    )
    expect(clean(html)).toBe(html)
    expect(html).toContain('\\4E2D文 // https://x')
    expect(html).toContain('data-name="大字"')
    expect(html).toContain('5.5 &lt; 6')
  })

  it('整页的写法留下里面的内容，提醒写片段；自己的标记属性不收', () => {
    const result = cleanFrameHtml('<!doctype html><html><body><p data-dfs-n="9">x</p></body></html>')
    expect(result.html).toBe('<p>x</p>')
    expect(result.removed[0]).toContain('写片段')
  })
})

describe('画面稿里的素材', () => {
  const html = `<style>.a{background:url(project:a%20b.png)}</style><img src="asset:${ASSET}#t=2"><svg><image href="material:m1"></image></svg><p>project:不是素材.png</p>`

  it('列出用到的素材，同一个只列一次', () => {
    expect(frameRefs(`${html}<img src="asset:${ASSET}">`)).toEqual([
      { kind: 'file', path: 'a b.png', at: null },
      { kind: 'asset', assetId: ASSET, at: null },
      { kind: 'material', id: 'm1', at: null },
    ])
  })

  it('换成别的素材，没写新的定格就留着原来的秒数', () => {
    const next = replaceFrameRef(
      html,
      parseFrameRef(`asset:${ASSET}`) as never,
      parseFrameRef('project:new.mp4') as never,
    )
    expect(next).toContain('src="project:new.mp4#t=2"')
    expect(next).toContain('url(project:a%20b.png)')
  })
})

describe('在页面上改一处', () => {
  const html = '<div data-name="小字">插件<br>已接入</div><p>前<b>中</b>后</p><svg><text>旧</text></svg>'

  it('改字：换行写成 <br>，尖括号转义，旧的字对不上就不写', () => {
    expect(setFrameText(html, 0, null, '插件\n已接入', '插件\n<b>接好</b>了')).toMatchObject({
      ok: true,
      html: expect.stringContaining('<div data-name="小字">插件<br>&lt;b&gt;接好&lt;/b&gt;了</div>'),
    })
    expect(setFrameText(html, 0, null, '别的字', 'x').ok).toBe(false)
    expect(setFrameText(html, 99, null, '', 'x').ok).toBe(false)
  })

  it('字夹着别的标签时只改点中的那一截', () => {
    expect(setFrameText(html, 2, null, '前后', 'x').ok).toBe(false)
    expect(setFrameText(html, 2, 2, '后', '后面')).toMatchObject({
      html: expect.stringContaining('<p>前<b>中</b>后面</p>'),
    })
    expect(setFrameText(html, 5, null, '旧', '新\n行')).toMatchObject({
      html: expect.stringContaining('<text>新 行</text>'),
    })
  })

  it('换图：<img> 换地址，背景图换第一张，样式表里的写到这一处', () => {
    const ref = parseFrameRef('project:新.png') as never
    const pictures = `<img src="asset:${ASSET}"><div style="color:red;background:url(project:a.png) center/cover"></div><div class="card"></div>`
    expect(setFrameImage(pictures, 0, ref)).toMatchObject({
      html: expect.stringContaining('<img src="project:新.png">'),
    })
    expect(setFrameImage(pictures, 1, ref)).toMatchObject({
      html: expect.stringContaining('color:red;background:url(project:新.png) center/cover'),
    })
    expect(setFrameImage(pictures, 2, ref)).toMatchObject({
      html: expect.stringContaining('style="background-image:url(project:新.png)"'),
    })
  })
})

describe('改了哪几处', () => {
  it('写出换了的字和图，只改样式的说不出来', () => {
    const html = (text: string, ref: string) => `<style>a{}</style><p>${text}<br>行</p><b>同</b><img src="${ref}">`
    expect(frameChanges(html('旧', 'project:a.png'), html('新', 'project:b.png'))).toBe(
      '「旧 行」 → 「新 行」，图 project:a.png → 图 project:b.png',
    )
    expect(frameChanges('<p>一</p>', '<p>一</p><p>二</p>')).toBe('已添加「二」')
    expect(frameChanges('<p style="color:red">一</p>', '<p>一</p>')).toBeNull()
  })
})

describe('发出去的画面稿', () => {
  const view = (html: string) =>
    frameDocument({
      html,
      width: 1080,
      height: 1920,
      urlOf: (ref) =>
        ref.kind === 'material'
          ? { url: '/api/media/missing?label=x', missing: '还没有：录一段' }
          : { url: '/api/media/ok', missing: null },
    })

  it('标上第几个元素，素材换成插件的地址，缺的标在那一处', () => {
    const html = view('<div><img src="project:a.png"></div><p style="background:url(material:m1)">x</p>')
    expect(html).toContain('<div data-dfs-n="0"><img src="/api/media/ok" data-dfs-n="1"></div>')
    expect(html).toContain('url(/api/media/missing?label=x)" data-dfs-n="2" data-dfs-missing="还没有：录一段"')
  })

  it('字幕只画出位置：清掉里面的字，显示成写着"字幕"的占位条；动画一律停住', () => {
    const html = view('<div data-caption="" style="left:60px">旧<b>口播</b></div>')
    expect(html).toContain('<div data-caption="" style="left:60px" data-dfs-n="0"></div>')
    expect(html).toContain("[data-caption]::after{content:'字幕'")
    expect(html).toContain('animation:none!important')
  })
})
