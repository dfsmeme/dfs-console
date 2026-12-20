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

const { MissingSide } = await import('./board-side')
const { PanelSide } = await import('./panel-side')
const cellEdit = await import('@dfs/ui/components/cell-edit')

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

const noEngine = { project: null, problem: '没有项目：.dfs/project.json 里没有写项目目录' }
const none = () => undefined

function panelSide(item: PanelView, options: { readOnlyReason?: string | null; shots?: PanelShots | null } = {}) {
  const board = state([item], noEngine)
  board.readOnlyReason = options.readOnlyReason ?? null
  return renderToStaticMarkup(
    createElement(PanelSide, {
      found: { panel: item, at: 2 },
      sinceSeen: item.unread,
      state: board,
      shots: options.shots === undefined ? { ids: ['s6', 's7', 's8'], numbers: [6, 7, 8] } : options.shots,
      disabled: board.readOnlyReason !== null,

      write: async () => null,
      run: async () => null,
      onOpen: none,
      onAdd: none,
      onDesign: none,
      onClose: none,
      onComment: async () => true,

      onTakes: none,
    }),
  )
}

function order(html: string, marks: readonly string[]) {
  return marks.map((mark) => html.indexOf(mark))
}

describe('缺素材清单', () => {
  const ready = panel({
    materials: [
      {
        id: 'm1',
        what: '截图',
        ref: { kind: 'file', path: 'screen.png' },
        state: null,
        media: null,
        segment: null,
        segmentProblem: null,
        doubt: '',
      },
    ],
  })
  const rest = ['p2', 'p3', 'p4'].map((id) => panel({ id, name: id }))

  function render(panels: PanelView[], target: { panel: string | null; scope?: string[] }) {
    return renderToStaticMarkup(
      createElement(MissingSide, {
        state: state(panels, noEngine),
        ...target,
        disabled: false,
        write: async () => null,
        onAll: none,
        onClose: none,
        onPanel: none,
        onAdd: none,
      }),
    )
  }

  it('本组或本分镜补齐后，保留全片缺项数和切换入口', () => {
    const group = render([ready, ...rest], { panel: null, scope: ['p1'] })
    expect(group).toContain('本组缺素材 0')
    expect(group).toContain('本组素材齐全')
    const one = render([ready, ...rest], { panel: 'p1' })
    expect(one).toContain('本分镜素材齐全')
    for (const html of [group, one]) {
      expect(html).toContain('data-testid="missing-all"')
      expect(html).toContain('全片缺素材 3')
      expect(html).not.toContain('全片素材齐全')
    }
  })

  it('全片清单显示其他组的分镜，所有分镜补齐才提示全片齐全', () => {
    const all = render([ready, ...rest], { panel: null })
    expect(all).toContain('全片缺素材 3')
    expect(all).toContain('4 p4')
    expect(all).not.toContain('missing-all')
    expect(render([ready], { panel: null })).toContain('全片素材齐全')
  })
})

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
    expect(since).toContain('自上次查看以来')
    expect(since).toContain('旧的口播')
    expect(since).toContain('新的口播')
    expect(since).toContain('已修改')
    expect(panelSide(panel())).not.toContain('since-seen')
  })

  it('没有名字时标题只写编号', () => {
    const html = panelSide(panel({ name: '' }))
    expect(html.slice(0, html.indexOf('</header>'))).toContain('>P03<')
  })

  it('只读时名字点不动', ({ onTestFinished }) => {
    const item = panel()
    const editCell = vi.spyOn(cellEdit, 'EditCell')
    onTestFinished(() => editCell.mockRestore())

    function clickName(readOnlyReason: string | null) {
      editCell.mockClear()
      const html = panelSide(item, { readOnlyReason })
      expect(html.slice(0, html.indexOf('</header>'))).toContain(item.name)
      const index = editCell.mock.calls.findIndex(([props]) => props.field === 'name')
      expect(index).toBeGreaterThanOrEqual(0)
      const start = vi.spyOn(editCell.mock.calls[index][0].cells, 'start')
      onTestFinished(() => start.mockRestore())
      const button = editCell.mock.results[index].value
      button.props.onClick({})
      return start
    }

    expect(clickName('旧版分镜尚未迁移')).not.toHaveBeenCalled()
    expect(clickName(null)).toHaveBeenCalledExactlyOnceWith(
      { id: item.id, field: 'name' },
      { value: item.name, version: item.version },
    )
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
    expect(html).toContain('S06–S08')
    const content = html.slice(html.indexOf('data-testid="side-content"'), html.indexOf('data-testid="side-materials"'))
    expect(order(content, ['panel-voice', 'panel-visual', 'panel-notes']).every((value) => value >= 0)).toBe(true)
    expect(html).not.toMatch(/side-shots|side-style|side-status|panel-seconds|stage-mark/)
  })

  it('一个镜头都没落入时写未落入镜头，镜头表读不到时不写', () => {
    expect(panelSide(panel(), { shots: { ids: [], numbers: [] } })).toContain('未落入镜头')
    expect(panelSide(panel(), { shots: null })).not.toMatch(/shots-link|shots-none/)
  })
})
