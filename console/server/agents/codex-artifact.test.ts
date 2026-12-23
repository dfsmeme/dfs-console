import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { generatedArtifact, MAX_GENERATED_BYTES } from './codex-artifact.ts'
import { codexToolImages } from './codex-mapping.ts'

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)
const THREAD = '01a29f29-0849-73c1-8254-a206541ee905'
const CALL = 'exec-dedd598b'

let home: string
let folder: string
let file: string

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'dfs-codex-image-')))
  folder = join(home, 'generated_images', THREAD)
  mkdirSync(folder, { recursive: true })
  file = join(folder, `${CALL}.png`)
  writeFileSync(file, PNG)
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const item = (fields: Record<string, unknown> = {}) => ({
  type: 'imageGeneration',
  id: CALL,
  status: 'completed',
  result: '',
  savedPath: file,
  ...fields,
})

describe('只有本机路径的 Codex 生图', () => {
  it('取得到本会话这次调用的图片', () => {
    expect(codexToolImages(item(), { home, thread: THREAD })).toEqual([
      { mimeType: 'image/png', data: PNG.toString('base64'), caption: null },
    ])
  })

  it('没有本机登录、换了会话或调用、生成失败时不取', () => {
    expect(codexToolImages(item())).toEqual([])
    expect(codexToolImages(item(), { home, thread: 'another-thread' })).toEqual([])
    expect(codexToolImages(item({ id: 'exec-other' }), { home, thread: THREAD })).toEqual([])
    expect(codexToolImages(item({ status: 'failed' }), { home, thread: THREAD })).toEqual([])
  })

  it('拒绝目录外的路径、软链接、硬链接、过大的文件和不是图片的内容', () => {
    const outside = join(home, 'secret.png')
    writeFileSync(outside, PNG)
    const read = (id: string, path = join(folder, `${id}.png`)) => generatedArtifact(home, THREAD, id, path)
    expect(read(CALL, outside)).toBeNull()
    expect(read(CALL, join(folder, '..', THREAD, `${CALL}.png`).replace(THREAD, `x/../${THREAD}`))).toBeNull()
    expect(read('../secret')).toBeNull()
    symlinkSync(outside, join(folder, 'soft.png'))
    expect(read('soft')).toBeNull()
    linkSync(outside, join(folder, 'hard.png'))
    expect(read('hard')).toBeNull()
    writeFileSync(join(folder, 'big.png'), PNG)
    truncateSync(join(folder, 'big.png'), MAX_GENERATED_BYTES + 1)
    expect(read('big')).toBeNull()
    writeFileSync(join(folder, 'text.png'), 'x'.repeat(64))
    expect(
      codexToolImages(item({ id: 'text', savedPath: join(folder, 'text.png') }), { home, thread: THREAD }),
    ).toEqual([])
    expect(read('missing')).toBeNull()
  })
})
