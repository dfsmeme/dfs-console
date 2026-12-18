import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { tempDir } from '../testing.ts'
import { THREAD_FILES_KEEP_MS, ThreadFiles } from './thread-files.ts'

const A = 'thr_0f688b72-0cd5-480c-9cf5-55829948000a'
const B = 'thr_0f688b72-0cd5-480c-9cf5-55829948000b'
const C = 'thr_0f688b72-0cd5-480c-9cf5-55829948000c'

let data: ReturnType<typeof tempDir>
let files: ThreadFiles

beforeEach(() => {
  data = tempDir()
  files = new ThreadFiles(data.dir)
})

afterEach(() => data.remove())

describe('会话取原件的只读目录（0203）', () => {
  it('在素材插件的缓存下按会话开一个，会话 ID 不像样的不开', () => {
    expect(files.dirFor(A)).toBe(join(data.dir, 'assets', 'threads', A))
    expect(existsSync(join(data.dir, 'assets', 'threads', A))).toBe(true)
    expect(files.dirFor('../x')).toBeNull()
  })

  it('会话删了、归档满 7 天的清掉，别的留着', async () => {
    for (const id of [A, B, C]) mkdirSync(files.dirFor(id) as string, { recursive: true })
    const now = 10 * THREAD_FILES_KEEP_MS
    await files.sweep(
      (id) => (id === A ? { archivedAt: null } : id === B ? { archivedAt: now - THREAD_FILES_KEEP_MS } : null),
      now,
    )
    expect(existsSync(join(data.dir, 'assets', 'threads', A))).toBe(true)
    expect(existsSync(join(data.dir, 'assets', 'threads', B))).toBe(false)
    expect(existsSync(join(data.dir, 'assets', 'threads', C))).toBe(false)
  })
})
