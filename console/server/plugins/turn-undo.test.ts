import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startTestConsole, type TestConsole } from '../test-console.ts'
import { addProject, echoPlugin, makeVideoRepo } from '../testing.ts'
import type { LoadedPlugin } from './manifests.ts'
import { PluginTurnUndo } from './turn-undo.ts'

function undoPlugin(turnUndo = 'turn-undo'): LoadedPlugin {
  const plugin = echoPlugin()
  return { ...plugin, manifest: { ...plugin.manifest, mcp: 'echo', turnUndo } }
}

describe('撤销一轮时问插件', () => {
  let c: TestConsole
  let projectId: string

  beforeEach(async () => {
    c = await startTestConsole({ plugins: [undoPlugin()] })
    makeVideoRepo(c.root, '003_a')
    projectId = addProject(c, '003_a')
  })

  afterEach(async () => {
    await c.close()
  })

  it('一轮结束时只问正在运行的；撤销时先启动这一轮改过数据的插件再问，再请它撤', async () => {
    const turns = new PluginTurnUndo(c.host)
    expect(await turns.describe(projectId, 'thr_a', 'turn_1')).toEqual([])
    expect(c.host.status(projectId, 'echo')?.state).toBe('stopped')
    const [checked] = await turns.check(projectId, 'thr_a', 'turn_1', ['echo'])
    expect(checked).toMatchObject({
      plugin: 'echo',
      name: '回声',
      error: null,
      report: { ok: true, changed: true, summary: '回声里的 turn_1', files: ['remotion/src/echo.json'], undone: false },
    })
    expect(c.host.status(projectId, 'echo')?.state).toBe('running')
    const [described] = await turns.describe(projectId, 'thr_a', 'turn_quiet')
    expect(described?.report?.changed).toBe(false)
    const [applied] = await turns.apply(projectId, 'thr_a', 'turn_1', ['echo'])
    expect(applied?.report?.undone).toBe(true)
    expect(await turns.apply(projectId, 'thr_a', 'turn_1', ['nope'])).toEqual([])
  })

  it('插件回的不是撤销的报告：写明格式不对', async () => {
    const other = await startTestConsole({ plugins: [undoPlugin('echo')] })
    makeVideoRepo(other.root, '004_b')
    const project = addProject(other, '004_b')
    const [answer] = await new PluginTurnUndo(other.host).check(project, 'thr_a', 'turn_1', ['echo'])
    expect(answer).toMatchObject({ report: null, error: '回声返回的格式无效' })
    await other.close()
  })
})
