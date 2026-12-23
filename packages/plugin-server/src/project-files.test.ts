import { pluginBase } from '@dfs/contracts'
import { afterEach, expect, it } from 'vitest'
import { projectIdFrom, readProjectEngine } from './project-files.ts'
import { cleanTempDirs, PROJECT_ID, tempDir, writeFile } from './testing.ts'

afterEach(cleanTempDirs)

it('工作台的项目 ID 优先，只有无项目前缀时才读本地清单', () => {
  const dir = tempDir()
  const other = 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8SA'
  expect(projectIdFrom('/', dir)).toBeNull()
  writeFile(dir, '.dfs/project.json', '{')
  expect(projectIdFrom('/', dir)).toBeNull()
  writeFile(dir, '.dfs/project.json', JSON.stringify({ id: PROJECT_ID }))
  expect(projectIdFrom('/', dir)).toBe(PROJECT_ID)
  expect(projectIdFrom(pluginBase(other, 'storyboard'), dir)).toBe(other)
  expect(projectIdFrom(pluginBase('invalid', 'shotlist'), dir)).toBeNull()
})

it('项目的工程只读 .dfs/project.json，读不到写明原因', () => {
  const dir = tempDir()
  writeFile(dir, 'remotion/package.json', JSON.stringify({ dependencies: { remotion: '4' } }))
  expect(readProjectEngine(dir)).toEqual({
    project: null,
    problem: '没有项目：项目里没有 .dfs/project.json（在工作台添加这个项目时会写它）',
  })
  writeFile(dir, '.dfs/project.json', '{"id":"p"}')
  expect(readProjectEngine(dir).problem).toBe('没有项目：.dfs/project.json 里还没有指定项目目录')
  writeFile(dir, '.dfs/project.json', '{"id":"p","engine":"remotion","engineDir":"video"}')
  expect(readProjectEngine(dir).problem).toBe('没有项目：.dfs/project.json 写的项目目录 video/ 不在')
  writeFile(dir, '.dfs/project.json', '{"id":"p","engine":"remotion","engineDir":"remotion"}')
  expect(readProjectEngine(dir)).toEqual({ project: { engine: 'remotion', dir: 'remotion' }, problem: null })
})
