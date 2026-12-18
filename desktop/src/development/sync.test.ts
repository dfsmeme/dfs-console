import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as files from '../../scripts/dev-files.ts'
import { publishDevelopment } from '../../scripts/dev-source.ts'
import { type DevelopmentBuild, openDevelopment } from '../../scripts/dev-sync.ts'
import { ClientSync, Editing, type Preview } from './sync.ts'

let dir: string
let root: string
let source: string
let client: ClientSync
const commit = vi.fn()
const discard = vi.fn()
const preview = vi.fn<(build: DevelopmentBuild) => Promise<Preview>>()

function publish(text: string) {
  const app = join(dir, 'app')
  mkdirSync(join(app, 'ui'), { recursive: true })
  for (const file of files.CLIENT_FILES) writeFileSync(join(app, file), text)
  const { publicKey } = publishDevelopment({
    target: 'client',
    platform: 'client',
    dir: app,
    source,
    state: join(dir, 'state'),
    paths: files.CLIENT_FILES,
  })
  return { publicKey, source }
}

function create() {
  return new ClientSync({ root, preview, changed: () => {} })
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'client-sync-'))
  root = join(dir, 'client')
  source = join(dir, 'share')
  vi.clearAllMocks()
  preview.mockResolvedValue({ commit, discard })
  client = create()
})

afterEach(async () => {
  await client.stop()
  vi.restoreAllMocks()
  rmSync(dir, { recursive: true, force: true })
})

async function first() {
  client.start(true, publish('one'))
  await vi.waitFor(() => expect(client.state().version).toMatch(/^dev\.1\./))
  await client.stop()
  expect(commit).toHaveBeenCalledOnce()
}

it('停止后不跟随来源，重开只恢复已提交的界面，重新启用才换新版', async () => {
  await first()
  publish('two')
  client = create()
  client.start(false)
  await vi.waitFor(() => expect(client.running).toBe(false))
  expect(client.state()).toEqual({ status: 'idle', version: expect.stringMatching(/^dev\.1\./) })
  client.start(true)
  await vi.waitFor(() => expect(client.state().version).toMatch(/^dev\.2\./))
  expect(commit).toHaveBeenCalledTimes(3)
  expect(discard).not.toHaveBeenCalled()
})

it('加载失败时保留内置页，拒绝未授权来源', async () => {
  const enrollment = publish('one')
  preview.mockRejectedValueOnce(new Error('bad page'))
  client.start(true, enrollment)
  await vi.waitFor(() => expect(client.state()).toEqual({ status: 'failed', version: null }))
  await client.stop()
  client.start(true, { ...enrollment, source: join(dir, 'another') })
  await vi.waitFor(() => expect(client.running).toBe(false))
  expect(client.state()).toEqual({ status: 'failed', version: null })
  expect(preview).toHaveBeenCalledOnce()
  expect(commit).not.toHaveBeenCalled()
})

it('保留正在编辑的界面，提交写盘失败时只丢弃预览', async () => {
  await first()
  const old = client.state().version
  publish('two')
  preview.mockRejectedValueOnce(new Editing())
  client.start(true)
  await vi.waitFor(() => expect(client.state()).toEqual({ status: 'waiting', version: old }))
  await client.stop()
  preview.mockImplementationOnce(async () => {
    vi.spyOn(files, 'atomicWrite').mockImplementationOnce(() => {
      throw new Error('disk full')
    })
    return { commit, discard }
  })
  client.start(true)
  await vi.waitFor(() => expect(client.state()).toEqual({ status: 'failed', version: old }))
  await client.stop()
  expect(commit).toHaveBeenCalledOnce()
  expect(discard).toHaveBeenCalledOnce()
  const saved = openDevelopment({ root, target: 'client' })
  try {
    expect(saved.current()?.version).toBe(old)
  } finally {
    saved.stop()
  }
})

it('停止等激活结束，不交错开两个同步器，窗口和重启版本一致', async () => {
  let finish!: () => void
  const gate = new Promise<Preview>((resolve) => {
    finish = () => resolve({ commit, discard })
  })
  preview.mockReturnValueOnce(gate)
  client.start(true, publish('one'))
  await vi.waitFor(() => expect(preview).toHaveBeenCalledOnce())
  const stop = client.stop()
  client.start(true)
  expect(client.state().status).toBe('stopping')
  finish()
  await stop
  expect(preview).toHaveBeenCalledOnce()
  expect(commit).toHaveBeenCalledOnce()
  expect(client.state().status).toBe('idle')
  const saved = openDevelopment({ root, target: 'client' })
  try {
    const version = saved.current()?.version
    expect(version).toMatch(/^dev\.1\./)
    expect(client.state().version).toBe(version)
  } finally {
    saved.stop()
  }
})

it('离线重启会重新核验本机缓存，篡改的文件不能进入预览', async () => {
  await first()
  const file = join(preview.mock.calls[0][0].dir, 'ui/app.js')
  expect(readFileSync(file, 'utf8')).toBe('one')
  writeFileSync(file, 'bad')
  client = create()
  client.start(false)
  await vi.waitFor(() => expect(client.running).toBe(false))
  expect(client.state()).toEqual({ status: 'failed', version: null })
  expect(preview).toHaveBeenCalledOnce()
})
