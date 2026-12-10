import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { copyIntoProject, targetProblem } from './project-files.ts'
import { tempDir } from './testing.ts'

let temp: ReturnType<typeof tempDir> | null = null

afterEach(() => {
  temp?.cleanup()
  temp = null
})

function setup() {
  temp = tempDir()
  const project = path.join(temp.dir, 'project')
  const outside = path.join(temp.dir, 'outside')
  mkdirSync(project)
  mkdirSync(outside)
  const font = path.join(temp.dir, 'font.otf')
  writeFileSync(font, 'FONT')
  return { project, outside, font }
}

describe('拷进项目', () => {
  it.each([
    ['', '要写拷到项目里的哪个路径'],
    ['/abs/a.otf', '写相对项目目录的路径'],
    ['a/../../b', '路径不能含 .. 或 .'],
    ['.git/hooks/x', '不能拷进 .dfs/ 和 .git/'],
    ['.dfs/project.json', '不能拷进 .dfs/ 和 .git/'],
    ['a\\b', '路径用 / 分隔'],
  ])('%s 不收', (to, problem) => {
    expect(targetProblem(to)).toBe(problem)
  })

  it('建好上级目录拷过去；一样的不再拷；不一样的先列出来，给了 overwrite 才覆盖', async () => {
    const { project, font } = setup()
    const item = { from: font, to: 'video/assets/fonts/a.otf', size: 4 }
    expect(await copyIntoProject(project, [item], false)).toEqual({ copied: [item.to], same: [], conflicts: [] })
    expect(readFileSync(path.join(project, item.to), 'utf8')).toBe('FONT')
    expect(await copyIntoProject(project, [item], false)).toEqual({ copied: [], same: [item.to], conflicts: [] })
    writeFileSync(path.join(project, item.to), 'OLD')
    expect(await copyIntoProject(project, [item], false)).toEqual({ copied: [], same: [], conflicts: [item.to] })
    expect(readFileSync(path.join(project, item.to), 'utf8')).toBe('OLD')
    expect((await copyIntoProject(project, [item], true)).copied).toEqual([item.to])
    expect(readFileSync(path.join(project, item.to), 'utf8')).toBe('FONT')
  })

  it('经链接拷到项目外面的不收', async () => {
    const { project, outside, font } = setup()
    symlinkSync(outside, path.join(project, 'out'))
    await expect(copyIntoProject(project, [{ from: font, to: 'out/a.otf', size: 4 }], false)).rejects.toThrow(
      '不在项目里',
    )
    symlinkSync(path.join(outside, 'x.otf'), path.join(project, 'x.otf'))
    await expect(copyIntoProject(project, [{ from: font, to: 'x.otf', size: 4 }], true)).rejects.toThrow('链接')
  })
})
