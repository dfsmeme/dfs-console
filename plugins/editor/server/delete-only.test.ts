import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  LANGUAGE_ENV,
  PLUGIN_TOKEN_ENV,
  PLUGIN_TOKEN_HEADER,
  PROJECT_DELETE_HEADER,
  PROJECT_DELETE_ONLY_ENV,
  pluginBase,
} from '@dfs/contracts'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { dataDirFor } from './project.ts'
import { recordEngineDirs } from './project-delete.ts'
import { engineKey } from './repo.ts'

const PROJECT = 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8S9'
const TOKEN = 'test-token'
const base = pluginBase(PROJECT, 'editor')
let root: string
let env: Record<string, string>
let child: ChildProcess | null

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'editor-delete-only-'))
  env = { DFS_PLUGIN_DATA_DIR: path.join(root, 'data'), DFS_PLUGIN_CACHE_DIR: path.join(root, 'cache') }
  child = null
})

afterEach(async () => {
  if (child && child.exitCode === null) {
    const closed = new Promise((resolve) => child?.once('close', resolve))
    child.kill()
    await closed
  }
  rmSync(root, { recursive: true, force: true })
})

function launch(args: string[]) {
  const started = spawn(process.execPath, ['--import', 'tsx', 'server/launch.ts', ...args], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: {
      ...process.env,
      ...env,
      [PLUGIN_TOKEN_ENV]: TOKEN,
      [LANGUAGE_ENV]: 'zh',
      [PROJECT_DELETE_ONLY_ENV]: '1',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  child = started
  return started
}

it('只清理时写明为什么拒绝，只删这个项目记过的目录', async () => {
  const probe = createServer()
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve))
  const { port } = probe.address() as { port: number }
  await new Promise((resolve) => probe.close(resolve))
  const repo = path.join(root, 'gone')
  const record = dataDirFor(repo, env)
  const old = dataDirFor(engineKey(repo, 'old-video'), env)
  const neighbour = dataDirFor(path.join(root, 'neighbour'), env)
  for (const dir of [record, old, neighbour]) mkdirSync(dir, { recursive: true })
  recordEngineDirs(record, ['old-video'])
  launch(['--repo', repo, '--port', `${port}`, '--base', base])
  const post = (headers: Record<string, string>, body: unknown) =>
    fetch(`http://127.0.0.1:${port}${base}api/project-delete`, {
      method: 'POST',
      headers: { [PLUGIN_TOKEN_HEADER]: TOKEN, 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
  const health = () =>
    fetch(`http://127.0.0.1:${port}${base}api/health`, { headers: { [PLUGIN_TOKEN_HEADER]: TOKEN } }).then(
      (res) => res.status,
      () => 0,
    )
  await expect.poll(health, { timeout: 20_000 }).toBe(200)
  const refused = await post({}, { projectId: PROJECT, action: 'apply' })
  expect([refused.status, await refused.json()]).toEqual([403, { error: '只有工作台删除项目时能调这个接口' }])
  expect((await post({ [PROJECT_DELETE_HEADER]: '1' }, { action: 'apply' })).status).toBe(400)
  expect(existsSync(old)).toBe(true)
  const applied = await post({ [PROJECT_DELETE_HEADER]: '1' }, { projectId: PROJECT, action: 'apply' })
  expect(await applied.json()).toMatchObject({ blocked: null, failures: [] })
  expect([record, old, neighbour].map((dir) => existsSync(dir))).toEqual([false, false, true])
}, 30_000)

it('缺项目目录时写明原因再退出', async () => {
  const started = launch(['--port', '9', '--base', base])
  let output = ''
  started.stderr?.on('data', (chunk) => {
    output += chunk
  })
  const code = await new Promise((resolve) => started.once('close', resolve))
  expect([code, output.trim()]).toEqual([2, '剪辑：只清理的方式只能由工作台按项目启动'])
}, 30_000)
