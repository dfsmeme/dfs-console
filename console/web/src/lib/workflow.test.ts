import { expect, it } from 'vitest'
import type { PluginStatus } from '../../../shared/api'
import { showsWorkflow, workflowEntries } from './workflow'

const shortcut = (order: number, section: string) => ({
  name: { zh: section, en: section },
  order,
  params: { section },
})
const plugin = (
  pluginId: string,
  scope: 'global' | 'project',
  shortcuts?: ReturnType<typeof shortcut>[],
  panel = true,
) => ({ pluginId, scope, panel, icon: null, workspace: { shortcuts } }) as unknown as PluginStatus

it('几个插件的入口按顺序排成一列，全局插件的带上当前项目；没写的、不能开窗口的不出现', () => {
  const entries = workflowEntries(
    [
      plugin('editor', 'project', [shortcut(7, 'renders')]),
      plugin('topics', 'global', [shortcut(2, 'topics'), shortcut(1, 'leads')]),
      plugin('assets', 'global'),
      plugin('hidden', 'global', [shortcut(3, 'x')], false),
    ],
    'prj_1',
  )
  expect(entries.map((entry) => [entry.key, entry.params])).toEqual([
    ['topics:1', { section: 'leads', project: 'prj_1' }],
    ['topics:2', { section: 'topics', project: 'prj_1' }],
    ['editor:7', { section: 'renders' }],
  ])
})

it('只在窗口正开着那一处时标当前，窗口没报过就不标', () => {
  const entry = { plugin: { pluginId: 'topics' }, shortcut: shortcut(1, 'leads') }
  expect(showsWorkflow(entry, 'topics', { section: 'leads', lead: 'x' })).toBe(true)
  expect(showsWorkflow(entry, 'topics', { section: 'topics' })).toBe(false)
  expect(showsWorkflow(entry, 'topics', null)).toBe(false)
  expect(showsWorkflow(entry, 'editor', { section: 'leads' })).toBe(false)
})
