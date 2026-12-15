import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { batchAfterQuiet, isSourceFile, type Watching, watchSources, watchTree } from './watch.ts'

describe('哪些文件算项目代码', () => {
  it.each([
    'src/Root.tsx',
    'src/chapters/c3.tsx',
    'src/lines.json',
    'src/timeline.ts',
    'package.json',
    'tsconfig.json',
    'remotion.config.ts',
    'scripts/stills.mjs',
  ])('算 %s', (rel) => {
    expect(isSourceFile(rel)).toBe(true)
  })

  it.each([
    'node_modules/remotion/dist/index.js',
    'src/node_modules/x.ts',
    '.cache/bundle/index.js',
    'src/.hidden/a.ts',
    'src/.DS_Store',
    'dist/index.js',
    'out/main.json',
    'scripts/lines.py',
    'public/fonts/a.ttf',
    'src/clip.mp4',
    '',
  ])('不算 %s', (rel) => {
    expect(isSourceFile(rel)).toBe(false)
  })
})

describe('攒一批再通知', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('安静一段时间后一次给出去重排序的文件', () => {
    const flush = vi.fn()
    const batch = batchAfterQuiet(100, flush)
    batch.add('b.ts')
    vi.advanceTimersByTime(80)
    batch.add('a.ts')
    batch.add('b.ts')
    vi.advanceTimersByTime(80)
    expect(flush).not.toHaveBeenCalled()
    vi.advanceTimersByTime(20)
    expect(flush).toHaveBeenCalledWith(['a.ts', 'b.ts'])
    batch.add('c.ts')
    batch.cancel()
    vi.advanceTimersByTime(200)
    expect(flush).toHaveBeenCalledTimes(1)
  })
})

function nextChange(collected: string[][], timeoutMs = 3000) {
  const start = collected.length
  return new Promise<string[]>((resolve, reject) => {
    const deadline = Date.now() + timeoutMs
    const poll = () => {
      if (collected.length > start) return resolve(collected.slice(start).flat())
      if (Date.now() > deadline) return reject(new Error('没有收到变化'))
      setTimeout(poll, 20)
    }
    poll()
  })
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 150))

describe('监听项目目录', () => {
  let dir: string
  let watching: Watching | null = null

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'editor-watch-'))
    for (const sub of ['src/chapters', 'public/clips', 'node_modules/remotion', '.cache']) {
      mkdirSync(path.join(dir, sub), { recursive: true })
    }
    writeFileSync(path.join(dir, 'package.json'), '{}')
  })

  afterEach(() => {
    watching?.close()
    watching = null
    rmSync(dir, { recursive: true, force: true })
  })

  it('报出代码文件的变化，不管 public、node_modules 和点开头的目录', async () => {
    const changes: string[][] = []
    watching = watchSources({
      dir,
      skipDirs: [path.join(dir, 'public')],
      debounceMs: 50,
      onChange: (files) => changes.push(files),
    })
    await settle()
    writeFileSync(path.join(dir, 'public/clips/a.json'), '{}')
    writeFileSync(path.join(dir, 'node_modules/remotion/x.ts'), '')
    writeFileSync(path.join(dir, '.cache/x.ts'), '')
    writeFileSync(path.join(dir, 'src/chapters/c3.tsx'), 'export {}')
    writeFileSync(path.join(dir, 'package.json'), '{"dependencies":{}}')
    const files = await nextChange(changes)
    expect(files).toContain('src/chapters/c3.tsx')
    expect(files).toContain('package.json')
    expect(
      files.some((file) => file.startsWith('public/') || file.includes('node_modules') || file.startsWith('.')),
    ).toBe(false)
  })

  it('后来新建的顶层目录也监听', async () => {
    const changes: string[][] = []
    watching = watchSources({ dir, skipDirs: [], debounceMs: 50, onChange: (files) => changes.push(files) })
    await settle()
    mkdirSync(path.join(dir, 'lib'))
    await settle()
    writeFileSync(path.join(dir, 'lib/util.ts'), 'export {}')
    expect(await nextChange(changes)).toContain('lib/util.ts')
  })

  it('public 换了文件时报出来', async () => {
    const changes: string[][] = []
    watching = watchTree({ dir: path.join(dir, 'public'), debounceMs: 50, onChange: (files) => changes.push(files) })
    await settle()
    writeFileSync(path.join(dir, 'public/clips/a.mp4'), 'new')
    expect(await nextChange(changes)).toContain('clips/a.mp4')
  })
})
