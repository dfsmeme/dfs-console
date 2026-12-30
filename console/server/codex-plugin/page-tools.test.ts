import { setAmbientLanguage } from '@dfs/contracts'
import { beforeEach, describe, expect, it } from 'vitest'
import { PANEL_TOOLS } from '../../shared/codex-panel.ts'
import type { Workbench } from './mcp.ts'
import { pageTools } from './page-tools.ts'
import { appOnly, type CodexBackend, type ToolContext } from './tool-module.ts'
import type { ProjectAccess } from './tools.ts'

const PROJECT = { id: 'prj_a', name: '测评', access: null }
const UNBOUND = { project: null, origin: null, near: [] }
const ready: Extract<Workbench, { state: 'ready' }> = {
  state: 'ready',
  name: 'desk',
  language: 'zh',
  embedOrigin: null,
  projects: [{ id: PROJECT.id, name: PROJECT.name }],
}
let done: unknown[]

let answer: Awaited<ReturnType<ToolContext['ask']>>
let asked: string[]
let held: ProjectAccess | null
let own: boolean

function context(thread: string | null, workbench: Workbench = ready): ToolContext {
  const note = (name: string) => async (_: unknown, project: string, access?: unknown) => {
    done.push([name, project, access])
    return { projects: [PROJECT], bound: UNBOUND, own }
  }
  return {
    caller: { thread, turn: null, call: null, cwd: null, forkedFrom: null, own },
    backend: {
      projects: async () => ({ projects: [{ ...PROJECT, access: held }], bound: UNBOUND, own }),
      bind: note('bind'),
      grant: note('grant'),
      revoke: note('revoke'),
    } as unknown as CodexBackend,
    ensure: async () => ready,
    workbench: async () => workbench,
    panel: async (request) => {
      done.push(request)
      return { stamp: 's', data: null }
    },
    ask: async ({ message }) => {
      asked.push(message)
      return answer
    },
    signal: new AbortController().signal,
  }
}

beforeEach(() => {
  done = []
  asked = []
  answer = null
  held = null
  own = true
  setAmbientLanguage('zh')
})

describe('DFS 页面专用工具', () => {
  it('全部只给页面，模型看不到', () => {
    const tools = pageTools.tools()
    expect(tools.map(({ name }) => name)).toEqual(Object.values(PANEL_TOOLS))
    expect(tools.every(appOnly)).toBe(true)
  })

  it('别的工具名不处理', async () => {
    expect(await pageTools.call('update_panel', {}, context('t'))).toBeNull()
  })

  it('参数里自带的动作名盖不过工具本身', async () => {
    await pageTools.call(PANEL_TOOLS.view, { do: 'change', project: PROJECT.id }, context('t'))
    expect(done).toEqual([{ do: 'view', project: PROJECT.id }])
  })

  it('放开权限要用户在 Codex 的确认框里答，照用户选的记；拒绝或弹不出来都不变', async () => {
    const args = { project: PROJECT.id, scope: 'render', library: true }
    const change = () => pageTools.call(PANEL_TOOLS.access, args, context('t'))
    await expect(change()).rejects.toThrow('弹不出确认框')
    answer = { action: 'decline' }
    await expect(change()).rejects.toThrow('没有得到你的确认')
    answer = { action: 'accept', content: {} }
    await expect(change()).rejects.toThrow()
    expect(done).toEqual([])
    answer = { action: 'accept', content: { access: 'edit' } }
    await change()
    expect(done).toEqual([['grant', PROJECT.id, { scope: 'edit', library: false }]])
    expect(asked).toHaveLength(4)
    expect(asked[0]).toContain(PROJECT.name)
  })

  it('收紧和收回不用再问', async () => {
    held = { scope: 'render', library: true }
    await pageTools.call(PANEL_TOOLS.access, { project: PROJECT.id, scope: 'read' }, context('t'))
    await pageTools.call(PANEL_TOOLS.access, { project: PROJECT.id, scope: null }, context('t'))
    expect(done).toEqual([
      ['grant', PROJECT.id, { scope: 'read', library: false }],
      ['revoke', PROJECT.id, undefined],
    ])
    expect(asked).toEqual([])
  })

  it('没有对话、项目不对、权限不认识时不授权', async () => {
    const args = { project: PROJECT.id, scope: 'edit', library: true }
    await expect(pageTools.call(PANEL_TOOLS.access, args, context(null))).rejects.toThrow('无法授权')
    await expect(pageTools.call(PANEL_TOOLS.access, { ...args, scope: 'all' }, context('t'))).rejects.toThrow()
    await expect(pageTools.call(PANEL_TOOLS.access, { ...args, project: 'prj_x' }, context('t'))).rejects.toThrow()
    expect([...done, ...asked]).toEqual([])
  })

  it('还认不出是哪个对话时不弹确认框，也不授权', async () => {
    own = false
    answer = { action: 'accept', content: { access: 'render' } }
    const args = { project: PROJECT.id, scope: 'read' }
    await expect(pageTools.call(PANEL_TOOLS.access, args, context('t'))).rejects.toThrow('认不出')
    expect([...done, ...asked]).toEqual([])
  })

  it('页面选项目只记关联，不动授权；不在对话里时不记', async () => {
    const answer = await pageTools.call(PANEL_TOOLS.bind, { project: PROJECT.id }, context('t'))
    expect(answer?.structuredContent).toMatchObject({ bound: UNBOUND, thread: 't' })
    await pageTools.call(PANEL_TOOLS.bind, { project: null }, context('t'))
    await pageTools.call(PANEL_TOOLS.bind, { project: PROJECT.id, carry: true }, context('t'))
    expect(done).toEqual([
      ['bind', PROJECT.id, { carry: false }],
      ['bind', null, { carry: false }],
      ['bind', PROJECT.id, { carry: true }],
    ])
    await expect(pageTools.call(PANEL_TOOLS.bind, { project: PROJECT.id }, context(null))).rejects.toThrow('不在 Codex')
    expect([done.length, asked]).toEqual([3, []])
  })

  it('工作台没开时交回状态，不去读项目', async () => {
    const stopped: Workbench = { state: 'stopped', embedOrigin: null }
    const answer = await pageTools.call(PANEL_TOOLS.projects, {}, context('t', stopped))
    expect(answer?.structuredContent).toEqual({ workbench: stopped })
    expect(done).toEqual([])
  })
})
