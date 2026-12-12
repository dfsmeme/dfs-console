import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { PanelView, StoryboardState } from '../../../shared/api'
import type { PanelShots } from './shot-ranges'

vi.hoisted(() => {
  const page = Object.assign(new EventTarget(), { location: new URL('http://localhost/') })
  Object.assign(page, { parent: page })
  Object.assign(globalThis, { window: page })
})

const { PanelSide } = await import('./panel-side')

function panel(patch: Partial<PanelView> = {}): PanelView {
  return {
    id: 'p1',
    name: '痛点对比',
    version: 3,
    by: 'agent',
    at: 0,
    lines: [{ id: 'p1_1', text: '之前想要做出这样的内容' }],
    visual: '全屏切入',
    materials: [],
    notes: '记得补拍',
    versions: 1,
    unread: null,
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
const none = () => undefined

function panelSide(item: PanelView, options: { disabled?: boolean; shots?: PanelShots | null } = {}) {
  const board = state([item], noEngine)
  return renderToStaticMarkup(
    createElement(PanelSide, {
      found: { panel: item, at: 2 },
      sinceSeen: item.unread,
      state: board,
      shots: options.shots === undefined ? { ids: ['s6', 's7', 's8'], first: 6, last: 8 } : options.shots,
      disabled: options.disabled ?? false,
      composing: false,
      write: async () => null,
      run: async () => null,
      onOpen: none,
      onAdd: none,
      onDesign: none,
      onClose: none,
      onComment: none,
      onSend: async () => true,
      onTakes: none,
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

  it('助手改过时写上次看过以后的改前改后', () => {
    const html = panelSide(
      panel({
        unread: {
          added: false,
          known: true,
          changes: [
            { field: 'voice', before: '旧的口播', after: '新的口播' },
            { field: 'materials', before: null, after: null },
          ],
        },
      }),
    )
    const since = /<section[^>]*data-testid="since-seen"[^>]*>(.*?)<\/section>/.exec(html)?.[1] ?? ''
    expect(since).toContain('上次看过以后')
    expect(since).toContain('旧的口播')
    expect(since).toContain('新的口播')
    expect(since).toContain('已修改')
    expect(panelSide(panel())).not.toContain('since-seen')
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

  it('落在哪几个镜头写在最上面，意见、内容、配图素材依次往下；不再有镜头、风格、秒数和状态一行', () => {
    const html = panelSide(panel())
    const at = order(html, [
      'data-testid="shots-link"',
      'data-testid="comment-text"',
      'data-testid="side-content"',
      'data-testid="side-materials"',
    ])
    expect(at.every((value) => value >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    expect(html).toContain('第 6–8 个镜头')
    const content = html.slice(html.indexOf('data-testid="side-content"'), html.indexOf('data-testid="side-materials"'))
    expect(order(content, ['panel-voice', 'panel-visual', 'panel-notes']).every((value) => value >= 0)).toBe(true)
    expect(html).not.toMatch(/side-shots|side-style|side-status|panel-seconds|stage-mark/)
  })

  it('一个镜头都没落入时写未落入镜头，镜头表读不到时不写', () => {
    expect(panelSide(panel(), { shots: { ids: [], first: 0, last: 0 } })).toContain('未落入镜头')
    expect(panelSide(panel(), { shots: null })).not.toMatch(/shots-link|shots-none/)
  })
})
