import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { PanelView, ShotView, StoryboardState } from '../../../shared/api'

vi.hoisted(() => {
  const page = Object.assign(new EventTarget(), { location: new URL('http://localhost/') })
  Object.assign(page, { parent: page })
  Object.assign(globalThis, { window: page })
})

const { PanelSide } = await import('./panel-side')
const { ShotSide } = await import('./shot-side')

function shot(id: string, patch: Partial<ShotView> = {}): ShotView {
  return {
    id,
    number: '1.1',
    version: 1,
    picture: '4-ab12cd',
    by: 'agent',
    at: 0,
    lines: ['p1_1'],
    motion: '慢慢推近',
    transition: '',
    hasHtml: false,
    frame: 'f',
    refs: [],
    versions: 1,
    build: null,
    design: { status: 'designed', changes: [], details: [] },
    ...patch,
  }
}

function panel(patch: Partial<PanelView> = {}): PanelView {
  return {
    id: 'p1',
    name: '痛点对比',
    version: 3,
    by: 'agent',
    at: 0,
    lines: [{ id: 'p1_1', text: '之前想要做出这样的内容' }],
    seconds: null,
    visual: '全屏切入',
    style: { styleIds: [], notes: '' },
    layers: [],
    materials: [],
    usedRefs: [],
    notes: '记得补拍',
    refs: [],
    versions: 1,
    build: null,
    design: { status: 'designed', changes: [], details: [] },
    uncovered: [],
    shots: [shot('p1_s1')],
    ...patch,
  }
}

function state(panels: PanelView[], engine: StoryboardState['engine']): StoryboardState {
  return {
    projectId: 'demo',
    readOnlyReason: null,
    revision: 1,
    version: 1,
    width: 1080,
    height: 1920,
    style: { main: null, noMain: false, styleIds: [], notes: '' },
    inheritedStyle: null,
    script: '',
    unplaced: [],
    layers: [],
    styles: {},
    panels,
    engine,
    libraryError: null,
    owner: { undo: null, context: null, through: 0 },
  }
}

const noEngine = { project: null, problem: '没有工程：.dfs/project.json 里没有写工程目录' }
const engine: StoryboardState['engine'] = { project: { dir: 'video', engine: 'hyperframes' }, problem: null }
const none = () => undefined

function panelSide(
  item: PanelView,
  options: { engine?: StoryboardState['engine']; disabled?: boolean; styleOpen?: boolean } = {},
) {
  const board = state([item], options.engine ?? noEngine)
  return renderToStaticMarkup(
    createElement(PanelSide, {
      found: { panel: item, at: 2 },
      state: board,
      styles: { styles: null, reload: none },
      disabled: options.disabled ?? false,
      composing: false,
      write: async () => null,
      run: async () => null,
      onOpen: none,
      onOpenShot: none,
      onAdd: none,
      onDesign: none,
      onClose: none,
      onComment: none,
      onSend: async () => true,
      onSaveStyle: none,
      onTakes: none,
      styleOpen: options.styleOpen ?? false,
      onStyleOpen: none,
    }),
  )
}

function order(html: string, marks: readonly string[]) {
  return marks.map((mark) => html.indexOf(mark))
}

describe('一条分镜的详情', () => {
  it('名字在标题行，下面不再有名字一段', () => {
    const html = panelSide(panel())
    const header = html.slice(0, html.indexOf('</header>'))
    expect(header).toContain('data-testid="panel-name"')
    expect(header).toContain('痛点对比')
    expect(header).toContain('data-cell="name"')
    expect(html.slice(html.indexOf('</header>'))).not.toContain('>名字<')
  })

  it('没有名字时标题写第几条', () => {
    const html = panelSide(panel({ name: '' }))
    expect(html.slice(0, html.indexOf('</header>'))).toContain('第 3 条')
  })

  it('只读时名字点不动', () => {
    const html = panelSide(panel(), { disabled: true })
    const name = html.slice(html.indexOf('data-testid="panel-name"'), html.indexOf('</header>'))
    expect(name).toContain('cursor-default')
  })

  it('本条意见在最上面，四段按内容、配图素材、镜头、风格排', () => {
    const html = panelSide(panel())
    const at = order(html, [
      'data-testid="side-status"',
      'data-testid="comment-text"',
      'data-testid="side-content"',
      'data-testid="side-materials"',
      'data-testid="side-shots"',
      'data-testid="side-style"',
    ])
    expect(at.every((value) => value >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    const content = html.slice(html.indexOf('data-testid="side-content"'), html.indexOf('data-testid="side-materials"'))
    expect(order(content, ['panel-voice', 'panel-visual', 'panel-notes']).every((value) => value >= 0)).toBe(true)
  })

  it('没有口播时内容一段有秒数', () => {
    const html = panelSide(panel({ lines: [], seconds: 3, shots: [] }))
    const content = html.slice(html.indexOf('data-testid="side-content"'), html.indexOf('data-testid="side-materials"'))
    expect(content).toContain('panel-seconds')
  })

  it('风格一段默认收着，标题旁写几层', () => {
    const layered = panel({
      layers: [
        { from: 'panel', kind: 'notes', notes: '冷色' },
        { from: 'board', kind: 'notes', notes: '暗底' },
      ],
    })
    const closed = panelSide(layered)
    expect(closed).toContain('2 层')
    expect(closed).toContain('aria-expanded="false"')
    expect(closed).not.toContain('style-notes')
    expect(panelSide(panel())).toContain('>无<')
    const open = panelSide(layered, { styleOpen: true })
    expect(open).toContain('aria-expanded="true"')
    expect(open).toContain('style-notes')
  })

  it('状态一行和表上一样，待更新逐项列出', () => {
    const html = panelSide(
      panel({
        build: { status: 'stale', version: 1, at: 0, changes: ['镜头 1.1的风格'], details: ['镜头 1.1的风格变了'] },
        design: { status: 'stale', changes: ['画面描述'], details: ['画面描述改了'] },
      }),
      { engine },
    )
    const status = html.slice(html.indexOf('data-testid="side-status"'), html.indexOf('data-testid="comment-text"'))
    expect(status).toContain('data-testid="stage-mark"')
    expect(status).toContain('画面待更新')
    expect(status).toContain('设计待更新')
    expect(status).toContain('video（HyperFrames）')
    expect(status).toContain('镜头 1.1的风格变了')
    expect(status).toContain('画面描述改了')
    expect(status).not.toContain('no-engine')
  })

  it('没有工程时写原因和去剪辑指定工程目录', () => {
    const html = panelSide(panel())
    const status = html.slice(html.indexOf('data-testid="side-status"'), html.indexOf('data-testid="comment-text"'))
    expect(status).toContain('data-testid="no-engine"')
    expect(status).toContain('没有工程')
    expect(status).toContain('data-testid="choose-engine"')
  })
})

describe('一个镜头的详情', () => {
  it('状态行在上，意见在关键帧下面，接着是内容', () => {
    const item = panel()
    const html = renderToStaticMarkup(
      createElement(ShotSide, {
        found: { panel: item, shot: item.shots[0] as ShotView, panelAt: 0, shotAt: 0 },
        state: state([item], noEngine),
        disabled: false,
        composing: false,
        write: async () => null,
        run: async () => null,
        onOpen: none,
        onOpenPanel: none,
        onDesign: none,
        onWatch: none,
        onClose: none,
        onComment: none,
        onSend: async () => true,
      }),
    )
    const at = order(html, [
      'data-testid="side-status"',
      'data-testid="shot-rough"',
      'data-testid="comment-text"',
      'data-testid="side-content"',
      'data-testid="shot-lines"',
      'data-testid="shot-motion"',
      'data-testid="shot-transition-field"',
    ])
    expect(at.every((value) => value >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })
})
