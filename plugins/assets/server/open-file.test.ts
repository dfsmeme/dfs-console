import { linkSync, mkdirSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { realpath } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FileProblem, openProjectFile, projectRelPath, sameContent } from './open-file.ts'
import { tempDir, writeFile } from './testing.ts'

let scratch: ReturnType<typeof tempDir>
let root: string

beforeEach(async () => {
  scratch = tempDir()
  mkdirSync(path.join(scratch.dir, 'project'))
  root = await realpath(path.join(scratch.dir, 'project'))
})

afterEach(() => scratch.remove())

function codeOf(run: () => unknown) {
  try {
    run()
  } catch (error) {
    if (error instanceof FileProblem) return error.code
    throw error
  }
  return 'ok'
}

async function opening(rel: string) {
  try {
    const opened = await openProjectFile(root, rel)
    await opened.close()
    return 'ok'
  } catch (error) {
    if (error instanceof FileProblem) return error.code
    throw error
  }
}

describe('工程里的路径', () => {
  it('相对、带 ./ 和工程内的绝对路径都认', () => {
    expect(projectRelPath('/work/p', './public/a.png')).toBe('public/a.png')
    expect(projectRelPath('/work/p', '/work/p/public/a.png')).toBe('public/a.png')
  })

  it('工程外、隐藏目录、node_modules、项目本身都拒绝', () => {
    expect(codeOf(() => projectRelPath('/work/p', '../q/a.png'))).toBe('outside')
    expect(codeOf(() => projectRelPath('/work/p', 'public/../../q/a.png'))).toBe('outside')
    expect(codeOf(() => projectRelPath('/work/p', '/work/p2/a.png'))).toBe('outside')
    expect(codeOf(() => projectRelPath('/work/p', '/work/p/../p2/a.png'))).toBe('outside')
    expect(codeOf(() => projectRelPath('/work/p', '.dfs/a.png'))).toBe('hidden')
    expect(codeOf(() => projectRelPath('/work/p', 'public/.a.png'))).toBe('hidden')
    expect(codeOf(() => projectRelPath('/work/p', 'node_modules/x/a.png'))).toBe('hidden')
    expect(codeOf(() => projectRelPath('/work/p', '.'))).toBe('folder')
  })

  it('Windows 的写法', () => {
    expect(projectRelPath('C:\\work\\p', 'public\\a.png', 'win32')).toBe('public/a.png')
    expect(projectRelPath('C:\\work\\p', 'c:\\work\\p\\public\\a.png', 'win32')).toBe('public/a.png')
    expect(codeOf(() => projectRelPath('C:\\work\\p', 'D:\\a.png', 'win32'))).toBe('outside')
    expect(codeOf(() => projectRelPath('C:\\work\\p', 'a.png:stream.png', 'win32'))).not.toBe('ok')
  })
})

describe('打开工程里的文件', () => {
  it('链接、目录链接里的、文件夹、别的种类、没有的都拒绝，硬链接能开', async () => {
    const outside = path.join(scratch.dir, 'outside')
    writeFile(path.join(outside, 'a.png'), 'secret')
    writeFile(path.join(root, 'a.png'), 'a')
    writeFile(path.join(root, 'notes.txt'), 'a')
    mkdirSync(path.join(root, 'folder.png'))
    symlinkSync(path.join(outside, 'a.png'), path.join(root, 'link.png'))
    symlinkSync(path.join(root, 'a.png'), path.join(root, 'inner.png'))
    symlinkSync(outside, path.join(root, 'dir'), 'junction')
    linkSync(path.join(root, 'a.png'), path.join(root, 'hard.png'))
    expect(await opening('a.png')).toBe('ok')
    expect(await opening('hard.png')).toBe('ok')
    expect(await opening('link.png')).toBe('link')
    expect(await opening('inner.png')).toBe('link')
    expect(await opening('dir/a.png')).toBe('link')
    expect(await opening('folder.png')).toBe('folder')
    expect(await opening('notes.txt')).toBe('notMedia')
    expect(await opening('gone.png')).toBe('missing')
    expect(await opening('a.png/b.png')).toBe('missing')
  })

  it('打开以后路径换成链接，读到的还是打开的那个；内容改了看得出来', async () => {
    const file = path.join(root, 'a.png')
    writeFile(file, 'first')
    writeFile(path.join(scratch.dir, 'secret.png'), 'secret')
    const opened = await openProjectFile(root, 'a.png')
    renameSync(file, path.join(root, 'b.png'))
    symlinkSync(path.join(scratch.dir, 'secret.png'), file)
    let text = ''
    for await (const chunk of opened.stream()) text += chunk
    expect(text).toBe('first')
    expect(sameContent(opened.opened, await opened.now())).toBe(true)
    writeFileSync(path.join(root, 'b.png'), 'longer than before')
    expect(sameContent(opened.opened, await opened.now())).toBe(false)
    await opened.close()
  })
})
