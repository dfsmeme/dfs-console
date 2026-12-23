import { type ChildProcess, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  LANGUAGE_CHANGED_EVENT,
  LANGUAGE_ENV,
  PLUGIN_TOKEN_ENV,
  PLUGIN_TOKEN_HEADER,
  PROJECT_DELETE_HEADER,
  type ProjectDeleteReport,
  pluginBase,
} from '@dfs/contracts'
import { afterEach, expect, it } from 'vitest'

const PROJECT = 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8S9'
const OTHER = 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8SA'
const TOKEN = 'test-token'
let root: string
let child: ChildProcess

afterEach(async () => {
  const closed = new Promise((resolve) => child.once('close', resolve))
  child.kill()
  await closed
  rmSync(root, { recursive: true, force: true })
})

async function freePort() {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as { port: number }
  await new Promise((resolve) => server.close(resolve))
  return port
}

it('网页工程也跟着工作台换语言', async () => {
  root = mkdtempSync(path.join(tmpdir(), 'editor-events-'))
  const repo = path.join(root, 'repo')
  mkdirSync(path.join(repo, '.dfs'), { recursive: true })
  writeFileSync(path.join(repo, '.dfs/project.json'), JSON.stringify({ id: PROJECT, engine: 'web', engineDir: '.' }))
  writeFileSync(path.join(repo, 'index.html'), '<!doctype html>')
  const port = await freePort()
  const base = pluginBase(PROJECT, 'editor')
  child = spawn(
    process.execPath,
    ['--import', 'tsx', 'server/launch.ts', '--repo', repo, '--port', `${port}`, '--base', base],
    {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      env: {
        ...process.env,
        [PLUGIN_TOKEN_ENV]: TOKEN,
        [LANGUAGE_ENV]: 'zh',
        DFS_PLUGIN_DATA_DIR: path.join(root, 'data'),
        DFS_PLUGIN_CACHE_DIR: path.join(root, 'cache'),
      },
      stdio: 'ignore',
    },
  )
  const post = (to: string, body: unknown) =>
    fetch(`http://127.0.0.1:${port}${base}${to}`, {
      method: 'POST',
      headers: { [PLUGIN_TOKEN_HEADER]: TOKEN, [PROJECT_DELETE_HEADER]: '1', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const refusal = async () =>
    ((await (await post('api/project-delete', { projectId: OTHER, action: 'check' })).json()) as ProjectDeleteReport)
      .blocked
  await expect.poll(refusal, { timeout: 20_000 }).toBe('此剪辑进程打开的不是该项目')
  expect((await post('api/host-events', { type: 'nope' })).status).toBe(400)
  expect((await post('api/host-events', { type: LANGUAGE_CHANGED_EVENT, language: 'en' })).status).toBe(200)
  expect(await refusal()).toBe("This Editor process isn't serving this project")
}, 30_000)
