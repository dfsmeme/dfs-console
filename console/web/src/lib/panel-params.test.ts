import { bilingual } from '@dfs/contracts'
import { expect, it } from 'vitest'
import type { PluginStatus } from '../../../shared/api'
import { showsContent } from './panel-params'

const name = bilingual({ zh: '项目风格', en: 'Project style' })
const section = {
  pluginId: 'storyboard',
  workspace: { order: 10, content: { name, params: { section: 'style' } } },
} as unknown as PluginStatus
const library = {
  pluginId: 'assets',
  workspace: { content: { name, params: { scope: 'project' } } },
} as unknown as PluginStatus

it('项目内容的一行只在窗口正开着那一处时标当前；没报过时只认除了这一行没有别的入口的窗口', () => {
  expect(showsContent(section, 'storyboard', { section: 'style', panel: 'p1' })).toBe(true)
  expect(showsContent(section, 'storyboard', {})).toBe(false)
  expect(showsContent(section, 'storyboard', null)).toBe(false)
  expect(showsContent(library, 'assets', null)).toBe(true)
  expect(showsContent(library, 'assets', { scope: 'all' })).toBe(false)
  for (const tab of ['shotlist', 'assets|x', null]) expect(showsContent(library, tab, null)).toBe(false)
})
