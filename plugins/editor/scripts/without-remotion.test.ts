import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { REMOTION_PACKAGE, stubSource } from './without-remotion.ts'

describe('发布版去掉 Remotion', () => {
  it('认出 Remotion 的包和子路径，别的不动', () => {
    expect(
      ['remotion', 'remotion/no-react', '@remotion/player', '@remotion/media-utils/x'].every((id) =>
        REMOTION_PACKAGE.test(id),
      ),
    ).toBe(true)
    expect(
      ['react', '@hyperframes/player', 'remotion-like', './remotion/internals'].some((id) => REMOTION_PACKAGE.test(id)),
    ).toBe(false)
  })

  it('替身导出同样的名字，取值、调用、new 都不出错', async () => {
    const source = stubSource(['Sequence', 'Internals', 'default', 'not-an-identifier'])
    const dir = mkdtempSync(join(tmpdir(), 'without-remotion-'))
    const file = join(dir, 'stub.mjs')
    writeFileSync(file, source)
    const stub = (await import(pathToFileURL(file).href)) as Record<string, unknown>
    rmSync(dir, { recursive: true, force: true })
    expect(Object.keys(stub).sort()).toEqual(['Internals', 'Sequence', 'default'])
    const internals = stub.Internals as { SequenceContext: { Provider: () => unknown } }
    expect(() => internals.SequenceContext.Provider()).not.toThrow()
    expect(() => new (stub.Sequence as new () => unknown)()).not.toThrow()
    expect(`${stub.Sequence}`).toBe('')
  })
})
