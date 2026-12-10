import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { affectsBundle, sourceFingerprint } from './fingerprint.ts'

let root: string

function write(rel: string, text: string) {
  const file = path.join(root, rel)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
  return file
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'editor-fingerprint-'))
  write('package.json', '{}')
  write('src/Root.tsx', 'export const Root = 1')
  write('src/lines.json', '{}')
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

const fingerprint = () => sourceFingerprint(root, [path.join(root, 'public')])

describe('源文件指纹', () => {
  it('改了源文件、加了文件、删了文件都会变', async () => {
    const first = await fingerprint()
    expect(await fingerprint()).toBe(first)
    write('src/Root.tsx', 'export const Root = 22')
    const changed = await fingerprint()
    expect(changed).not.toBe(first)
    write('src/scenes/C6.tsx', 'export {}')
    expect(await fingerprint()).not.toBe(changed)
  })

  it('同样大小但改了时间也算变了', async () => {
    const file = write('src/a.ts', 'a')
    utimesSync(file, new Date(1_000_000), new Date(1_000_000))
    const first = await fingerprint()
    utimesSync(file, new Date(2_000_000), new Date(2_000_000))
    expect(await fingerprint()).not.toBe(first)
  })

  it('不看 node_modules、public、输出目录、点开头的目录和不进打包的文件', async () => {
    const first = await fingerprint()
    write('node_modules/x/index.js', '1')
    write('public/intro/a.mp4', '1')
    write('out/render.json', '1')
    write('.cache/bundle/index.js', '1')
    write('scripts/__pycache__/a.pyc', '1')
    write('scripts/lines.py', '1')
    expect(await fingerprint()).toBe(first)
  })

  it('图片、字体这类 import 进代码的资源也算', () => {
    expect(affectsBundle('logo.png')).toBe(true)
    expect(affectsBundle('font.woff2')).toBe(true)
    expect(affectsBundle('Root.tsx')).toBe(true)
    expect(affectsBundle('notes.md')).toBe(false)
    expect(affectsBundle('.DS_Store')).toBe(false)
  })
})
