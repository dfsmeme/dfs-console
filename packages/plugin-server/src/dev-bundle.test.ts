import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  type BundleFiles,
  DevBundle,
  FIRST_BUILD_WAIT_MS,
  type KeptBundle,
  loadBundle,
  QUIET_MS,
  saveBundle,
  sourceSignature,
} from './dev-bundle.ts'

const files = (name: string): BundleFiles => new Map([[`assets/${name}.js`, new Uint8Array([1])]])

function setup() {
  const timers = new Set<{ ms: number; run: () => void }>()
  const state = { signature: 'a', failed: [] as string[], builds: 0, kept: null as KeptBundle | null }
  const waiting: { done: (files: BundleFiles) => void; fail: (error: Error) => void }[] = []
  const bundle = new DevBundle({
    signature: async () => state.signature,
    build: () => {
      state.builds += 1
      return new Promise((done, fail) => {
        waiting.push({ done, fail })
      })
    },
    load: async () => state.kept,
    save: async (kept) => {
      state.kept = kept
    },
    failed: (error) => state.failed.push(error.message),
    schedule: (run, ms) => {
      const timer = { ms, run }
      timers.add(timer)
      return () => {
        timers.delete(timer)
      }
    },
  })
  const settle = () => new Promise((resolve) => setImmediate(resolve))
  const fire = (ms: number) => {
    for (const timer of [...timers])
      if (timer.ms === ms) {
        timers.delete(timer)
        timer.run()
      }
  }
  const finish = async (name: string) => {
    await settle()
    waiting.shift()?.done(files(name))
    await settle()
  }
  return { bundle, state, waiting, settle, fire, finish }
}

describe('开发模式的预先打包', () => {
  it('第一次打包没好时等它，好了就用', async () => {
    const { bundle, finish } = setup()
    void bundle.start()
    const asked = bundle.current()
    await finish('one')
    expect((await asked)?.files.has('assets/one.js')).toBe(true)
  })

  it('等得太久或打包失败就不用，照原来的路径加载', async () => {
    const slow = setup()
    void slow.bundle.start()
    const asked = slow.bundle.current()
    slow.fire(FIRST_BUILD_WAIT_MS)
    expect(await asked).toBeNull()

    const broken = setup()
    void broken.bundle.start()
    await broken.settle()
    broken.waiting.shift()?.fail(new Error('坏了'))
    await broken.settle()
    expect(await broken.bundle.current()).toBeNull()
    expect(broken.state.failed).toEqual(['坏了'])
  })

  it('源码一变马上不用旧包，停手以后重新打包；旧包的文件留给还开着的页面', async () => {
    const { bundle, state, fire, finish } = setup()
    void bundle.start()
    await finish('one')
    const first = await bundle.current()
    state.signature = 'b'
    bundle.changed()
    expect(await bundle.current()).toBeNull()
    expect(state.builds).toBe(1)
    fire(QUIET_MS)
    await finish('two')
    const second = await bundle.current()
    expect(second?.id).not.toBe(first?.id)
    expect(second?.files.has('assets/two.js')).toBe(true)
    expect(bundle.file('assets/one.js')).not.toBeNull()
  })

  it('没收到改动的通知，给之前也会发现源码变了', async () => {
    const { bundle, state, finish } = setup()
    void bundle.start()
    await finish('one')
    state.signature = 'b'
    expect(await bundle.current()).toBeNull()
  })

  it('打包途中源码变了，这一份不用', async () => {
    const { bundle, state, settle, fire, finish } = setup()
    void bundle.start()
    await settle()
    state.signature = 'b'
    bundle.changed()
    await finish('mixed')
    expect(await bundle.current()).toBeNull()
    expect(bundle.file('assets/mixed.js')).toBeNull()
    fire(QUIET_MS)
    await finish('two')
    expect((await bundle.current())?.files.has('assets/two.js')).toBe(true)
  })

  it('重新启动时源码没变就用上次存下的，变了就重新打包', async () => {
    const same = setup()
    same.state.kept = { signature: 'a', files: files('kept') }
    await same.bundle.start()
    expect((await same.bundle.current())?.files.has('assets/kept.js')).toBe(true)
    expect(same.state.builds).toBe(0)

    const moved = setup()
    moved.state.kept = { signature: 'old', files: files('kept') }
    void moved.bundle.start()
    await moved.finish('new')
    expect((await moved.bundle.current())?.files.has('assets/new.js')).toBe(true)
    expect(moved.bundle.file('assets/kept.js')).toBeNull()
    expect(moved.state.kept?.signature).toBe('a')
  })

  it('关掉以后不再打包', async () => {
    const { bundle, state, fire, finish } = setup()
    void bundle.start()
    await finish('one')
    bundle.close()
    bundle.changed()
    fire(QUIET_MS)
    expect(state.builds).toBe(1)
  })
})

describe('存下的包', () => {
  it('存了能原样读回；缺了、坏了就当没有', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'dfs-dev-kept-'))
    try {
      const file = path.join(dir, 'cache', 'dev-bundle.bin')
      const bundle = { signature: 's', files: new Map([['index.html', new Uint8Array([60])]]) }
      await saveBundle(file, bundle)
      expect(await loadBundle(file)).toEqual(bundle)
      writeFileSync(file, 'x')
      await expect(loadBundle(file)).rejects.toThrow()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('源码有没有变', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dfs-dev-bundle-'))
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('改内容、加文件、删文件都算变，没动就不变', async () => {
    const nested = path.join(dir, 'web', 'src')
    const config = path.join(dir, 'vite.config.ts')
    mkdirSync(nested, { recursive: true })
    writeFileSync(path.join(nested, 'a.ts'), 'a')
    writeFileSync(config, 'c')
    const sources = [config, path.join(dir, 'web')]
    const first = await sourceSignature(sources)
    expect(await sourceSignature(sources)).toBe(first)
    writeFileSync(path.join(nested, 'b.ts'), 'b')
    const added = await sourceSignature(sources)
    expect(added).not.toBe(first)
    rmSync(path.join(nested, 'b.ts'))
    utimesSync(path.join(nested, 'a.ts'), 1, 1)
    expect(await sourceSignature(sources)).not.toBe(first)
  })
})
