import { describe, expect, it } from 'vitest'
import type { ElementRef } from '../shared/api.ts'
import { FRAME_PICK_GUARD } from './frame-pick-guard.ts'
import { locateElements, parseElementsRequest, parseSourceTree, sourceFileOf } from './hyperframes-elements.ts'
import { GUARD_SCRIPT } from './hyperframes-page.ts'
import { parseSnapshots, snapshotArgs } from './hyperframes-stills.ts'

const INDEX = [
  '<!doctype html>',
  '<html><head><style>.card { color: red }</style>',
  '<script>const fake = "<div id=\\"cards\\">"</script></head>',
  '<body>',
  '  <main id="root" data-composition-id="main">',
  '    <!-- <div class="card">注释里的不算</div> -->',
  '    <section class="clip shot" data-composition-id="ai_intro">',
  '      <div class="card"><h3>甲</h3><img src="a.png"><p>说明</p></div>',
  '      <div class="card"><h3>乙</h3><span><b>深一层</b></span></div>',
  '    </section>',
  '    <div data-composition-src="compositions/outro.html"></div>',
  '  </main>',
  '</body></html>',
].join('\n')

const OUTRO = [
  '<template>',
  '  <div data-composition-id="outro">',
  '    <div class="card">尾</div>',
  '  </div>',
  '</template>',
].join('\n')

const SOURCES = [
  { file: 'index.html', text: INDEX },
  { file: 'compositions/outro.html', text: OUTRO },
]

const ref = (given: Partial<ElementRef>): ElementRef => ({
  file: null,
  tag: 'div',
  selector: null,
  before: 0,
  anchor: null,
  path: [],
  ...given,
})

describe('点中的元素对回 HTML 里的位置', () => {
  it('按 id、合成 ID、第几个 class 找起始标签，跳过注释和脚本里的字', () => {
    const at = locateElements(
      SOURCES,
      [
        ref({ selector: '#root', tag: 'main' }),
        ref({ selector: '[data-composition-id="ai_intro"]', tag: 'section' }),
        ref({ selector: '.card', before: 1 }),
        ref({ selector: '.card', file: 'compositions/outro.html' }),
        ref({ selector: '#nothing' }),
      ],
      'video',
    )
    expect(at).toEqual([
      { file: 'video/index.html', line: 5, column: 3 },
      { file: 'video/index.html', line: 7, column: 5 },
      { file: 'video/index.html', line: 9, column: 7 },
      { file: 'video/compositions/outro.html', line: 3, column: 5 },
      null,
    ])
  })

  it('没有 id 和 class 的按外面最近一个找得到的往里数第几个子元素', () => {
    const at = locateElements(
      SOURCES,
      [
        ref({ tag: 'b', anchor: 2, path: [1, 0] }),
        ref({ tag: 'span', anchor: 2, path: [1] }),
        ref({ selector: '.card', before: 1 }),
        ref({ tag: 'p', anchor: 2, path: [5] }),
      ],
      'video',
    )
    expect(at[0]).toEqual({ file: 'video/index.html', line: 9, column: 41 })
    expect(at[1]).toEqual({ file: 'video/index.html', line: 9, column: 35 })
    expect(at[3]).toBeNull()
  })

  it('子合成的文件只认工程里的相对路径', () => {
    expect(sourceFileOf(null)).toBe('index.html')
    expect(sourceFileOf('./compositions/outro.html?v=2')).toBe('compositions/outro.html')
    expect(sourceFileOf('../secret.html')).toBeNull()
    expect(sourceFileOf('/etc/passwd')).toBeNull()
  })

  it('template 里的元素算宿主的子元素，void 元素不吞后面的兄弟', () => {
    const tree = parseSourceTree('<div><img src=a><br/><p>x</p></div>')
    expect(tree.children[0]?.children.map((node) => node.tag)).toEqual(['img', 'br', 'p'])
  })

  it('请求格式不对的不收', () => {
    expect(parseElementsRequest({ elements: [ref({ anchor: 1 }), ref({})] })).toHaveLength(2)
    expect(parseElementsRequest({ elements: [ref({ anchor: 0 })] })).toBeNull()
    expect(parseElementsRequest({ elements: [ref({ anchor: 5 })] })).toBeNull()
    expect(parseElementsRequest({ elements: [{ ...ref({}), before: -1 }] })).toBeNull()
    expect(parseElementsRequest({ elements: [{ ...ref({}), tag: '' }] })).toBeNull()
    expect(parseElementsRequest(null)).toBeNull()
  })
})

describe('隔离框里的守卫答点选', () => {
  it('守卫里带着点选的应答，能编译', () => {
    expect(GUARD_SCRIPT).toContain(FRAME_PICK_GUARD)
    expect(GUARD_SCRIPT).toContain("event.data.type === 'pick'")
    expect(() => new Function(GUARD_SCRIPT)).not.toThrow()
  })
})

describe('HyperFrames 的截图', () => {
  it('用 snapshot 截那一刻，不加片尾，输出到给的目录', () => {
    expect(snapshotArgs('/p/video', [9.0004], '/c/out')).toEqual([
      'snapshot',
      '/p/video',
      '--at',
      '9',
      '--no-end',
      '--output',
      '/c/out',
      '--json',
      '--timeout',
      '30000',
    ])
  })

  it('读 --json 的结果，日志在前面也认', () => {
    expect(
      parseSnapshots('◆ capturing\n{\n "ok": true,\n "frames": [{ "path": "/c/out/f.png", "time": 9 }]\n}'),
    ).toEqual({
      ok: true,
      files: ['/c/out/f.png'],
    })
    expect(parseSnapshots('{"ok": false, "error": "timeout"}')).toEqual({
      ok: false,
      error: 'HyperFrames 截图失败：timeout',
    })
    expect(parseSnapshots('boom')).toEqual({ ok: false, error: 'HyperFrames 截图失败' })
  })
})
