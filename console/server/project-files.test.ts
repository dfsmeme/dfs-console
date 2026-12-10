import { mkdirSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { LocatedFile } from '../shared/api.ts'
import { issuePairingCode } from './pairing-codes.ts'
import { byteRange, findBySuffix, locateProjectFile, rawProjectFile } from './project-files.ts'
import { addProject, makeVideoRepo, startTestConsole, tempDir, writeText } from './testing.ts'

let scratch: ReturnType<typeof tempDir>
let repo: string
const cleanups: (() => unknown)[] = []

beforeEach(() => {
  scratch = tempDir()
  repo = makeVideoRepo(scratch.dir, 'work/001_demo')
  writeText(join(repo, 'remotion/src/chapters/example.tsx'), 'export {}\n')
  writeText(join(repo, 'remotion/public/example/clip.mp4'), 'mp4')
  writeText(join(repo, 'remotion/node_modules/x/example.tsx'), 'nope')
})

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  scratch.remove()
})

describe('助手回复里的文件路径', () => {
  it('相对工程根的路径和工程里的绝对路径都换成工程里的路径', () => {
    expect(locateProjectFile(repo, 'remotion/public/example/clip.mp4')).toEqual({
      state: 'file',
      path: 'remotion/public/example/clip.mp4',
    })
    expect(locateProjectFile(repo, join(repo, 'remotion/src/chapters/example.tsx'))).toEqual({
      state: 'file',
      path: 'remotion/src/chapters/example.tsx',
    })
    expect(locateProjectFile(repo, './remotion/src')).toEqual({ state: 'dir', path: 'remotion/src' })
  })

  it('只写了文件名或后半段时在工程里找，只有一个对得上才算（不看 node_modules 和点开头的目录）', () => {
    expect(locateProjectFile(repo, 'example.tsx')).toEqual({ state: 'file', path: 'remotion/src/chapters/example.tsx' })
    expect(locateProjectFile(repo, 'example/clip.mp4')).toEqual({
      state: 'file',
      path: 'remotion/public/example/clip.mp4',
    })
    writeText(join(repo, 'remotion/src/other/example.tsx'), 'export {}\n')
    expect(locateProjectFile(repo, 'example.tsx')).toEqual({ state: 'missing', path: 'example.tsx' })
  })

  it('找不到的写明，工程外的不去找', () => {
    expect(locateProjectFile(repo, 'remotion/src/gone.tsx')).toEqual({
      state: 'missing',
      path: 'remotion/src/gone.tsx',
    })
    writeText(join(scratch.dir, 'notes/a.md'), 'x')
    expect(locateProjectFile(repo, join(scratch.dir, 'notes/a.md'))).toEqual({
      state: 'outside',
      path: join(scratch.dir, 'notes/a.md'),
    })
    expect(locateProjectFile(repo, '../../notes/a.md')).toEqual({
      state: 'outside',
      path: join(scratch.dir, 'notes/a.md'),
    })
    expect(locateProjectFile(repo, '~/notes/a.md', scratch.dir)).toEqual({
      state: 'outside',
      path: join(scratch.dir, 'notes/a.md'),
    })
  })

  it('指到工程外的链接也算工程外', () => {
    mkdirSync(join(scratch.dir, 'elsewhere'))
    writeText(join(scratch.dir, 'elsewhere/secret.txt'), 'x')
    symlinkSync(join(scratch.dir, 'elsewhere'), join(repo, 'linked'))
    expect(locateProjectFile(repo, 'linked/secret.txt').state).toBe('outside')
  })

  it('找的时候有上限', () => {
    for (let i = 0; i < 30; i++) writeText(join(repo, `a/f${i}.txt`), 'x')
    expect(findBySuffix(repo, 'f29.txt', 10)).toBeNull()
    expect(findBySuffix(repo, 'f29.txt')).toBe('a/f29.txt')
  })

  it('接口要会话，按项目 ID 找工程', async () => {
    const c = await startTestConsole({ home: scratch.dir })
    cleanups.push(c.close)
    makeVideoRepo(c.root, 'v/002_x')
    writeText(join(c.root, 'v/002_x/remotion/public/a.png'), 'png')
    const id = addProject(c, 'v/002_x')
    const url = `${c.origin}/api/projects/${id}/files/locate?path=${encodeURIComponent('a.png')}`
    expect((await fetch(url)).status).toBe(401)
    const { code } = issuePairingCode(c.db)
    const paired = await fetch(`${c.origin}/api/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: code }),
    })
    const cookie = (paired.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
    const located = (await (await fetch(url, { headers: { cookie } })).json()) as LocatedFile
    expect(located).toEqual({ state: 'file', path: 'remotion/public/a.png' })
    const missingProject = await fetch(`${c.origin}/api/projects/prj_nope/files/locate?path=a.png`, {
      headers: { cookie },
    })
    expect(missingProject.status).toBe(404)
  })
})

describe('在浏览器里打开原文件', () => {
  it('只给工程里浏览器能打开的文件', () => {
    expect(rawProjectFile(repo, 'remotion/public/example/clip.mp4')).toMatchObject({
      ok: true,
      size: 3,
      type: 'video/mp4',
    })
    expect(rawProjectFile(repo, 'remotion/src/chapters/example.tsx')).toMatchObject({
      ok: true,
      type: 'text/plain; charset=utf-8',
    })
    writeText(join(repo, 'pack.zip'), 'zip')
    expect(rawProjectFile(repo, 'pack.zip')).toMatchObject({ ok: false, status: 415 })
    expect(rawProjectFile(repo, 'nope.png')).toMatchObject({ ok: false, status: 404 })
    expect(rawProjectFile(repo, 'remotion/src')).toMatchObject({ ok: false })
    writeText(join(scratch.dir, 'outside.png'), 'x')
    expect(rawProjectFile(repo, '../../outside.png')).toMatchObject({ ok: false, status: 404 })
    expect(rawProjectFile(repo, join(scratch.dir, 'outside.png'))).toMatchObject({ ok: false, status: 404 })
    mkdirSync(join(scratch.dir, 'elsewhere'))
    writeText(join(scratch.dir, 'elsewhere/secret.txt'), 'x')
    symlinkSync(join(scratch.dir, 'elsewhere'), join(repo, 'linked'))
    expect(rawProjectFile(repo, 'linked/secret.txt')).toMatchObject({ ok: false, status: 404 })
  })

  it('分段读', () => {
    expect(byteRange(undefined, 10)).toBeNull()
    expect(byteRange('bytes=0-', 10)).toEqual({ start: 0, end: 9 })
    expect(byteRange('bytes=2-4', 10)).toEqual({ start: 2, end: 4 })
    expect(byteRange('bytes=5-99', 10)).toEqual({ start: 5, end: 9 })
    expect(byteRange('bytes=-3', 10)).toEqual({ start: 7, end: 9 })
    expect(byteRange('bytes=10-', 10)).toBe('invalid')
    expect(byteRange('bytes=0-1,3-4', 10)).toBeNull()
  })

  it('接口要会话，带分段，页面不能跑脚本', async () => {
    const c = await startTestConsole({ home: scratch.dir })
    cleanups.push(c.close)
    makeVideoRepo(c.root, 'v/003_x')
    writeText(join(c.root, 'v/003_x/notes/a.html'), '<script>alert(1)</script>')
    const id = addProject(c, 'v/003_x')
    const url = `${c.origin}/api/projects/${id}/files/raw?path=${encodeURIComponent('notes/a.html')}`
    expect((await fetch(url)).status).toBe(401)
    const { code } = issuePairingCode(c.db)
    const paired = await fetch(`${c.origin}/api/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: code }),
    })
    const cookie = (paired.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
    const whole = await fetch(url, { headers: { cookie } })
    expect(whole.status).toBe(200)
    expect(whole.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect(whole.headers.get('content-security-policy')).toBe('sandbox')
    expect(await whole.text()).toBe('<script>alert(1)</script>')
    const part = await fetch(url, { headers: { cookie, range: 'bytes=1-6' } })
    expect(part.status).toBe(206)
    expect(part.headers.get('content-range')).toBe('bytes 1-6/25')
    expect(await part.text()).toBe('script')
    const missing = await fetch(`${c.origin}/api/projects/${id}/files/raw?path=nope.png`, { headers: { cookie } })
    expect(missing.status).toBe(404)
  })
})
