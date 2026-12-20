import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { basename, join } from 'node:path'
import type { Duplex } from 'node:stream'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: { repo: { type: 'string' }, port: { type: 'string' }, base: { type: 'string' } },
})
const repo = values.repo ?? ''
const port = Number(values.port)
const base = values.base ?? '/'
const token = process.env.DFS_PLUGIN_TOKEN
const launched: unknown = JSON.parse(process.env.DFS_PLUGIN_SETTINGS ?? 'null')
let current = launched
const launchedStorage: unknown = JSON.parse(process.env.DFS_PLUGIN_STORAGE ?? 'null')
const storageLog: unknown[] = []
let storageHolds = 0
let pauseStarted = 0
const eventLog: unknown[] = []
const deleteLog: unknown[] = []
const openHits: string[] = []
const changes = new Map<string, string>()
const paused = new Map<string, () => void>()
const waiting = new Map<string, () => void>()
const hostUrl = process.env.DFS_PLUGIN_HOST_URL ?? ''
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

function authorized(req: IncomingMessage) {
  return Boolean(token) && req.headers['x-dfs-plugin-token'] === token
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`)
}

function page() {
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" href="data:," />
    <title>回声插件</title>
    <style>
      :root { color-scheme: light dark; }
      body { margin: 0; padding: 24px; background: transparent; color: #8a8594; font: 14px/1.6 system-ui, sans-serif; }
      h1 { margin: 0 0 8px; font-size: 18px; color: #7553ff; }
      code { font-family: ui-monospace, monospace; word-break: break-all; }
    </style>
  </head>
  <body>
    <h1>回声插件</h1>
    <p>工程：<code>${escapeHtml(basename(repo))}</code></p>
    <p>前缀：<code>${escapeHtml(base)}</code></p>
    <p>设置：<code>${escapeHtml(JSON.stringify(current))}</code></p>
    <p>WebSocket：<code id="ws">连接中…</code></p>
    <script>
      const out = document.getElementById('ws')
      const url = new URL('ws', location.href)
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      const socket = new WebSocket(url)
      socket.onopen = () => socket.send('你好')
      socket.onmessage = (event) => { out.textContent = event.data }
      socket.onerror = () => { out.textContent = '连接失败' }
    </script>
  </body>
</html>
`
}

function cardPage(params: URLSearchParams) {
  const shown = [...params].filter(([key]) => key !== 'card' && key !== 'owner' && key !== 'project')
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" href="data:," />
    <title>回声卡片</title>
    <style>
      :root { color-scheme: light dark; }
      body { margin: 0; padding: 12px 14px; background: transparent; color: #8a8594; font: 14px/1.6 system-ui, sans-serif; }
      .box { border: 1px solid #8a859455; border-radius: 10px; padding: 10px 12px; }
      h1 { margin: 0 0 4px; font-size: 14px; color: #7553ff; }
      code { font-family: ui-monospace, monospace; word-break: break-all; }
      button { margin-top: 8px; margin-right: 6px; }
    </style>
  </head>
  <body>
    <div class="box" id="box">
      <h1>回声卡片</h1>
      ${shown.map(([key, value]) => `<div><code>${escapeHtml(key)}=${escapeHtml(value)}</code></div>`).join('')}
      <div>主题：<code id="theme">未收到</code></div>
      <button id="grow" type="button">加一行</button>
      <button id="link" type="button">打开全部项目</button>
    </div>
    <script>
      const post = (message) => parent.postMessage(message, location.origin)
      const report = () => post({ method: 'ui/notifications/size-changed', params: { height: document.documentElement.scrollHeight } })
      new ResizeObserver(report).observe(document.body)
      report()
      window.addEventListener('message', (event) => {
        if (event.data?.method === 'ui/notifications/host-context-changed') document.getElementById('theme').textContent = event.data.params.theme
      })
      document.getElementById('grow').onclick = () => {
        const line = document.createElement('div')
        line.textContent = '多出来的一行'
        document.getElementById('box').append(line)
      }
      document.getElementById('link').onclick = () => post({ method: 'ui/open-link', id: 'echo-link', params: { url: '/' } })
    </script>
  </body>
</html>
`
}

function send(res: ServerResponse, status: number, type: string, body: string) {
  res.writeHead(status, { 'content-type': `${type}; charset=utf-8` })
  res.end(body)
}

const server = createServer((req, res) => {
  if (!authorized(req)) return send(res, 401, 'text/plain', 'token required')
  const path = new URL(req.url ?? '/', 'http://localhost').pathname
  if (path === `${base}health`) return send(res, 200, 'application/json', JSON.stringify({ ok: true }))
  if (path === `${base}write` || path === `${base}undo-write`) {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      const json = (value: unknown) => send(res, 200, 'application/json', JSON.stringify(value))
      if (path === `${base}undo-write`) {
        const changed = changes.get(body.turnId) === body.threadId
        if (changed && body.action === 'apply') changes.delete(body.turnId)
        return json({ ok: true, changed, undone: changed && body.action === 'apply' })
      }
      const title = req.headers['x-dfs-agent-language'] === 'en' ? 'Write' : '写入'
      if (body.method === 'tools/list')
        return json({
          jsonrpc: '2.0',
          id: body.id,
          result: { tools: [{ name: 'write', title, annotations: { readOnlyHint: false } }] },
        })
      const key = String(body.params.arguments.id)
      if (body.method === 'test/wait') {
        if (paused.has(key)) return json({ ok: true })
        waiting.set(key, () => json({ ok: true }))
        return
      }
      if (body.method === 'test/release') {
        paused.get(key)?.()
        paused.delete(key)
        return json({ ok: true })
      }
      changes.set(String(req.headers['x-dfs-turn-id']), String(req.headers['x-dfs-thread-id']))
      const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
      const write = (path: string, text: string) => {
        const file = join(repo, path)
        const before = existsSync(file) ? digest(readFileSync(file)) : null
        writeFileSync(file, text)
        return { path, before, after: digest(text) }
      }
      const scenario = new URL(req.url ?? '/', 'http://localhost').searchParams.get('pause')
      const save = () => {
        const prefix =
          scenario === 'before' || scenario === 'prewrite' ? readFileSync(join(repo, 'sample.txt'), 'utf8') : ''
        const files = scenario === 'dataOnly' ? [] : [write('sample.txt', prefix + key)]
        if (scenario === 'multiple') files.push(write('more.txt', 'another write'))
        const id = req.headers['x-dfs-tool-writes']
        if (id && files.length && scenario !== 'missing') {
          const receipt = { id: scenario === 'stale' ? 'x'.repeat(22) : id, files }
          res.setHeader('x-dfs-tool-writes', encodeURIComponent(JSON.stringify(receipt)))
        }
      }
      const meta = { 'dfs/subject': key, 'dfs/card': { window: 'echo', title, key } }
      if (scenario !== 'prewrite') save()
      const reply = () => {
        if (scenario === 'prewrite') save()
        json({ jsonrpc: '2.0', id: body.id, result: { content: [], _meta: meta } })
      }
      if (scenario === null) return reply()
      paused.set(key, reply)
      waiting.get(key)?.()
      waiting.delete(key)
    })
    return
  }
  if (path === `${base}turn-undo` && req.method === 'POST') {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const request = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>
      const report = {
        ok: true,
        changed: request.turnId !== 'turn_quiet',
        summary: `回声里的 ${String(request.turnId)}`,
        items: [String(request.turnId)],
        conflicts: [],
        files: ['remotion/src/echo.json'],
        undone: request.action === 'apply',
      }
      send(res, 200, 'application/json', JSON.stringify(report))
    })
    return
  }
  if (path === `${base}open-hits`) return send(res, 200, 'application/json', JSON.stringify(openHits))
  if (path.startsWith(`${base}open/`)) {
    openHits.push(`${req.method} ${path.slice(base.length)}`)
    if (path.endsWith('/slow')) {
      res.writeHead(200, { 'content-type': 'application/octet-stream' })
      const timer = setInterval(() => res.write('x'), 10)
      res.on('close', () => clearInterval(timer))
      return
    }
    return send(res, 200, 'application/json', JSON.stringify({ method: req.method, headers: req.headers }))
  }
  if (path === `${base}echo` || path.startsWith(`${base}api/uploads/`)) {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8')
      if (body.includes('"method":"tools/list"')) {
        const tools = [{ name: 'say_hello', title: '打招呼' }, { name: 'plain' }]
        return send(res, 200, 'application/json', JSON.stringify({ jsonrpc: '2.0', id: 1, result: { tools } }))
      }
      send(
        res,
        200,
        'application/json',
        JSON.stringify({ method: req.method, url: req.url, headers: req.headers, body }),
      )
    })
    return
  }
  if (path === `${base}reply`) {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const type = new URL(req.url ?? '/', 'http://localhost').searchParams.get('type') ?? 'application/json'
      res.writeHead(200, { 'content-type': type })
      res.end(Buffer.concat(chunks))
    })
    return
  }
  if (path === `${base}call-host`) {
    const target = new URL(req.url ?? '/', 'http://localhost').searchParams.get('path') ?? '/host/projects'
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      fetch(`${hostUrl}${target}`, {
        method: req.method,
        headers: { 'x-dfs-plugin-token': token ?? '', 'content-type': 'application/json' },
        ...(req.method === 'GET' ? {} : { body: Buffer.concat(chunks) }),
      })
        .then(async (answer) => send(res, answer.status, 'application/json', await answer.text()))
        .catch((error: Error) => send(res, 502, 'text/plain', error.message))
    })
    return
  }
  if (path === `${base}call-created` && req.method === 'POST') {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      fetch(`${hostUrl}/host/created`, {
        method: 'POST',
        headers: { 'x-dfs-plugin-token': token ?? '', 'content-type': 'application/json' },
        body: Buffer.concat(chunks),
      })
        .then(async (answer) => send(res, answer.status, 'application/json', await answer.text()))
        .catch((error: Error) => send(res, 502, 'text/plain', error.message))
    })
    return
  }
  if (path === `${base}settings` && req.method === 'GET') {
    return send(res, 200, 'application/json', JSON.stringify({ launched, current }))
  }
  if (path === `${base}settings` && req.method === 'PUT') {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      try {
        current = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        send(res, 200, 'application/json', JSON.stringify({ ok: true }))
      } catch {
        send(res, 400, 'text/plain', 'bad json')
      }
    })
    return
  }
  if (path === `${base}storage` && req.method === 'GET') {
    const tasks = storageHolds > 0 ? [{ label: 'slow write', interruptible: false }] : []
    return send(
      res,
      200,
      'application/json',
      JSON.stringify({ launched: launchedStorage, received: storageLog, tasks }),
    )
  }
  if (path === `${base}storage` && req.method === 'PUT') {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const value = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { moving?: boolean }
      storageLog.push(value)
      if (value.moving && process.env.ECHO_REFUSE_PAUSE === '1') return send(res, 500, 'text/plain', '停不下来')
      const hold = value.moving ? Number(process.env.ECHO_SLOW_PAUSE ?? 0) : 0
      if (hold > 0 && pauseStarted === 0) pauseStarted = Date.now()
      const left = hold > 0 ? Math.max(0, pauseStarted + hold - Date.now()) : 0
      if (left === 0) return send(res, 200, 'application/json', JSON.stringify({ ok: true }))
      storageHolds += 1
      setTimeout(() => {
        storageHolds -= 1
        send(res, 200, 'application/json', JSON.stringify({ ok: true }))
      }, left)
    })
    return
  }
  if (path === `${base}project-deletes`) return send(res, 200, 'application/json', JSON.stringify(deleteLog))
  if (path === `${base}project-delete` && req.method === 'POST') {
    if (!req.headers['x-dfs-project-delete']) return send(res, 403, 'text/plain', 'console only')
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const request = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>
      deleteLog.push(request)
      const dataDir = process.env.DFS_PLUGIN_DATA_DIR
      const blocked =
        process.env.ECHO_DELETE_BLOCKED || (request.action === 'apply' && process.env.ECHO_APPLY_BLOCKED) || null
      if (request.action === 'apply' && dataDir && !blocked) {
        mkdirSync(dataDir, { recursive: true })
        writeFileSync(
          join(dataDir, `deleted-${String(request.projectId)}`),
          process.env.DFS_PLUGIN_DELETE_ONLY ? 'delete-only' : 'running',
        )
      }
      const report = {
        blocked,
        deletes: [{ text: `回声的记录 2 条`, items: ['第一条', '第二条'] }],
        keeps: process.env.ECHO_DELETE_KEEP ? [{ text: process.env.ECHO_DELETE_KEEP }] : [],
        failures:
          request.action === 'apply' && process.env.ECHO_DELETE_FAIL
            ? [{ text: process.env.ECHO_DELETE_FAIL, path: '/echo/left' }]
            : [],
      }
      send(res, 200, 'application/json', JSON.stringify(report))
    })
    return
  }
  if (path === `${base}events` && req.method === 'GET') {
    return send(res, 200, 'application/json', JSON.stringify(eventLog))
  }
  if (path === `${base}events` && req.method === 'POST') {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      eventLog.push(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      send(res, 200, 'application/json', JSON.stringify({ ok: true }))
    })
    return
  }
  if (path === `${base}call-plugin`) {
    const target = new URL(req.url ?? '/', 'http://localhost').searchParams.get('path') ?? ''
    fetch(`${hostUrl}${target}`, {
      method: req.method === 'POST' ? 'POST' : 'GET',
      headers: { 'x-dfs-plugin-token': token ?? '', 'content-type': 'application/json' },
      ...(req.method === 'POST' ? { body: '{"from":"plugin"}' } : {}),
    })
      .then(async (answer) => send(res, answer.status, 'application/json', await answer.text()))
      .catch((error: Error) => send(res, 502, 'text/plain', error.message))
    return
  }
  if (path === `${base}exit` && req.method === 'POST') {
    send(res, 200, 'text/plain', 'bye')
    setTimeout(() => process.exit(3), 20)
    return
  }
  if (path === base) {
    const query = new URL(req.url ?? '/', 'http://localhost').searchParams
    return send(res, 200, 'text/html', query.has('card') ? cardPage(query) : page())
  }
  send(res, 404, 'text/plain', 'not found')
})

function encodeFrame(opcode: number, payload: Buffer) {
  const header =
    payload.length < 126
      ? Buffer.from([0x80 | opcode, payload.length])
      : Buffer.from([0x80 | opcode, 126, payload.length >> 8, payload.length & 0xff])
  return Buffer.concat([header, payload])
}

function readFrame(buffer: Buffer) {
  if (buffer.length < 2) return undefined
  const opcode = buffer[0] & 0x0f
  const masked = (buffer[1] & 0x80) !== 0
  let length = buffer[1] & 0x7f
  let offset = 2
  if (length === 126) {
    if (buffer.length < 4) return undefined
    length = buffer.readUInt16BE(2)
    offset = 4
  } else if (length === 127) {
    if (buffer.length < 10) return undefined
    length = Number(buffer.readBigUInt64BE(2))
    offset = 10
  }
  const mask = masked ? buffer.subarray(offset, offset + 4) : undefined
  if (masked) offset += 4
  if (buffer.length < offset + length) return undefined
  const payload = Buffer.from(buffer.subarray(offset, offset + length))
  if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4]
  return { opcode, payload, size: offset + length }
}

server.on('upgrade', (req: IncomingMessage, socket: Duplex) => {
  const path = new URL(req.url ?? '/', 'http://localhost').pathname
  if (!authorized(req) || path !== `${base}ws`) {
    socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
    return
  }
  const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}${WS_GUID}`).digest('base64')
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
  )
  let buffered = Buffer.alloc(0)
  socket.on('error', () => socket.destroy())
  socket.on('data', (chunk: Buffer) => {
    buffered = Buffer.concat([buffered, chunk])
    for (let frame = readFrame(buffered); frame; frame = readFrame(buffered)) {
      buffered = buffered.subarray(frame.size)
      if (frame.opcode === 0x8) {
        socket.end(encodeFrame(0x8, Buffer.alloc(0)))
        return
      }
      if (frame.opcode === 0x9) socket.write(encodeFrame(0xa, frame.payload))
      if (frame.opcode === 0x1) {
        const cookie = req.headers.cookie ?? ''
        const device = req.headers['x-dfs-device-id'] ?? ''
        socket.write(
          encodeFrame(0x1, Buffer.from(`回声：${frame.payload.toString('utf8')}｜cookie=${cookie}｜device=${device}`)),
        )
      }
    }
  })
})

server.listen(port, '127.0.0.1', () => {
  console.log(`回声插件：http://127.0.0.1:${port}${base}（工程 ${repo}）`)
})
