import { appendFileSync, createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { compareVersions } from '@dfs/updater/version'

const { values } = parseArgs({
  options: {
    root: { type: 'string' },
    port: { type: 'string', default: '0' },
  },
})
if (!values.root) throw new Error('用法：node scripts/serve-fake-release.ts --root <目录> [--port N]')
const root = values.root

interface Fault {
  match: string
  status?: number
  headers?: Record<string, string>
  body?: string
  cutAfter?: number
  bytesPerSecond?: number
  times?: number
}

const used = new Map<string, number>()

function faults(): Fault[] {
  const file = join(root, 'faults.json')
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Fault[]) : []
}

function published() {
  return readdirSync(root)
    .filter((name) => /^v.+\.json$/.test(name) && name !== 'faults.json')
    .map((name) => ({
      tag: name.slice(0, -5),
      ...(JSON.parse(readFileSync(join(root, name), 'utf8')) as { draft: boolean; body: string; publishedAt?: string }),
    }))
    .filter((item) => !item.draft)
    .sort((a, b) => compareVersions(b.tag, a.tag))
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  const range = req.headers.range ? ` range=${req.headers.range}` : ''
  appendFileSync(join(root, 'requests.log'), `${new Date().toISOString()} ${req.method} ${url.pathname}${range}\n`)
  const fault = faults().find((item) => {
    if (!url.pathname.includes(item.match)) return false
    const key = JSON.stringify(item)
    if (item.times !== undefined && (used.get(key) ?? 0) >= item.times) return false
    used.set(key, (used.get(key) ?? 0) + 1)
    return true
  })
  if (fault?.status) {
    res.writeHead(fault.status, fault.headers ?? {}).end(fault.body ?? '')
    return
  }
  const origin = `http://${req.headers.host}`
  const rest = /^\/repos\/([^/]+)\/([^/]+)\/releases\/latest$/.exec(url.pathname)
  if (rest) {
    const latest = published()[0]
    if (!latest) {
      res.writeHead(404).end('{"message":"Not Found"}')
      return
    }
    const dir = join(root, 'download', latest.tag)
    const base = `${origin}/${rest[1]}/${rest[2]}/releases`
    res.setHeader('content-type', 'application/json')
    res.end(
      JSON.stringify({
        tag_name: latest.tag,
        html_url: `${base}/tag/${latest.tag}`,
        body: latest.body,
        published_at: latest.publishedAt ?? null,
        assets: readdirSync(dir).map((name) => ({
          name,
          size: statSync(join(dir, name)).size,
          browser_download_url: `${base}/download/${latest.tag}/${name}`,
        })),
      }),
    )
    return
  }
  const file = /^\/[^/]+\/[^/]+\/releases\/(?:latest\/download|download\/([^/]+))\/([^/]+)$/.exec(url.pathname)
  const tag = file ? (file[1] ?? published()[0]?.tag) : null
  const ok = tag && published().some((item) => item.tag === tag)
  const path = ok && file?.[2] ? join(root, 'download', tag, file[2]) : null
  if (!path || !existsSync(path)) {
    res.writeHead(404).end('Not Found')
    return
  }
  const stat = statSync(path)
  const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`
  const headers: Record<string, string> = {
    'content-type': 'application/octet-stream',
    'accept-ranges': 'bytes',
    etag,
    'last-modified': stat.mtime.toUTCString(),
  }
  const asked = /^bytes=(\d+)-$/.exec(req.headers.range ?? '')
  const ifRange = req.headers['if-range']
  let start = 0
  if (asked && (!ifRange || ifRange === etag || ifRange === headers['last-modified'])) {
    start = Number(asked[1])
    if (start >= stat.size) {
      res.writeHead(416, { 'content-range': `bytes */${stat.size}` }).end()
      return
    }
    res.writeHead(206, {
      ...headers,
      'content-range': `bytes ${start}-${stat.size - 1}/${stat.size}`,
      'content-length': String(stat.size - start),
    })
  } else res.writeHead(200, { ...headers, 'content-length': String(stat.size) })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  const stream = createReadStream(path, { start })
  if (!fault?.cutAfter && !fault?.bytesPerSecond) {
    stream.pipe(res)
    return
  }
  let sent = 0
  stream.on('data', (chunk) => {
    const bytes = chunk as Buffer
    const room = fault.cutAfter ? fault.cutAfter - sent : bytes.length
    const piece = bytes.subarray(0, Math.max(0, room))
    sent += piece.length
    if (piece.length) res.write(piece)
    if (fault.cutAfter && sent >= fault.cutAfter) {
      stream.destroy()
      setTimeout(() => res.destroy(), 50)
      return
    }
    if (fault.bytesPerSecond) {
      stream.pause()
      setTimeout(() => stream.resume(), Math.ceil((bytes.length / fault.bytesPerSecond) * 1000))
    }
  })
  stream.on('end', () => res.end())
})

server.listen(Number(values.port), '127.0.0.1', () => {
  const address = server.address()
  console.log(`假发布站：http://127.0.0.1:${typeof address === 'object' && address ? address.port : values.port}`)
})
