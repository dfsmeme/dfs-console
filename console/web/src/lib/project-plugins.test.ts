import { afterEach, expect, it, vi } from 'vitest'
import type { PluginStatus } from '../../../shared/api'
import { api } from './api'
import { subscribeConsoleEvents } from './events'
import { getProjectEntry, openProject, subscribeProjectEntries, watchStartingPlugins } from './project-plugins'

vi.mock('./api', () => ({ api: vi.fn() }))
vi.mock('./events', () => ({ subscribeConsoleEvents: vi.fn(() => () => {}) }))
function opened(id: string) {
  const project = { id, name: id, dir: `/tmp/${id}` }
  const status: PluginStatus = {
    projectId: id,
    pluginId: 'storyboard',
    name: '分镜',
    description: null,
    icon: null,
    scope: 'project',
    sidebar: null,
    panel: true,
    state: 'starting',
    base: '/',
    viewUrl: '/',
    windows: [],
    reason: null,
    logTail: [],
  }
  return { project, plugins: [status] as const }
}

afterEach(() => {
  vi.clearAllMocks()
  vi.useRealTimers()
})

it('打开项目的响应晚于就绪通知时保留就绪状态', async () => {
  const result = opened('early-event')
  const status = { ...result.plugins[0], state: 'running' as const }
  const stop = subscribeProjectEntries(() => {})
  vi.mocked(api).mockResolvedValueOnce(result)
  const request = openProject(result.project.id)
  vi.mocked(subscribeConsoleEvents).mock.calls[0]?.[0].onEvent({ type: 'plugin', status })
  await request
  stop()
  expect(getProjectEntry(result.project.id).plugins).toEqual([status])
})

it.each(['running', 'failed'] as const)('错过通知后核对状态，进入 %s 后停止查询', async (state) => {
  vi.useFakeTimers()
  const result = opened(state)
  const status = { ...result.plugins[0], state }
  vi.mocked(api).mockResolvedValueOnce(result).mockRejectedValueOnce(new Error()).mockResolvedValueOnce([status])
  await openProject(state)
  const stop = watchStartingPlugins(state)
  try {
    await vi.advanceTimersByTimeAsync(10_000)
    expect(getProjectEntry(state).plugins).toEqual([status])
    expect(api).toHaveBeenCalledTimes(3)
  } finally {
    stop()
  }
})
