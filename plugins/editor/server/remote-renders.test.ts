import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import {
  HOST_REMOTE_RENDERS_PATH,
  PLUGIN_HOST_URL_ENV,
  PLUGIN_REMOTE_RENDERS_ENV,
  PLUGIN_TOKEN_ENV,
  PLUGIN_TOKEN_HEADER,
} from '@dfs/contracts'
import { expect, it } from 'vitest'

const listen = async (server: ReturnType<typeof createServer>) => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return (server.address() as AddressInfo).port
}

it('远程出片页主动读状态时，回那台机器上的出片记录', async () => {
  const renders = { active: null, records: [{ id: 'rnd_a' }], nextRound: 2 }
  const host = createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    res.end(
      JSON.stringify(
        req.url?.endsWith(HOST_REMOTE_RENDERS_PATH)
          ? { ok: true, value: { renders, engines: null } }
          : { ok: false, code: 'x', error: 'x' },
      ),
    )
  })
  const hostPort = await listen(host)
  const spare = createServer()
  const port = await listen(spare)
  spare.close()
  await once(spare, 'close')
  const child = spawn(
    process.execPath,
    ['--import', 'tsx', 'server/remote-renders.ts', '--repo', '.', '--port', String(port), '--base', '/x/'],
    {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      env: {
        ...process.env,
        [PLUGIN_TOKEN_ENV]: 'test',
        [PLUGIN_HOST_URL_ENV]: `http://127.0.0.1:${hostPort}`,
        [PLUGIN_REMOTE_RENDERS_ENV]: 'other-machine',
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  )
  try {
    await once(child.stdout, 'data')
    const res = await fetch(`http://127.0.0.1:${port}/x/h/api/renders`, { headers: { [PLUGIN_TOKEN_HEADER]: 'test' } })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      records: [{ id: 'rnd_a' }],
      remote: { machine: 'other-machine', problem: null },
    })
  } finally {
    const gone = once(child, 'exit')
    child.kill()
    await gone
    host.closeAllConnections()
    host.close()
  }
}, 20_000)
