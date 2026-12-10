import { createServer, type IncomingMessage, request, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import { brotliDecompressSync, createBrotliDecompress, createGunzip, gunzipSync, gzipSync } from 'node:zlib'
import { getRequestListener } from '@hono/node-server'
import { Hono } from 'hono'
import { afterEach, describe, expect, it } from 'vitest'
import {
  compressedEtag,
  compressResponses,
  isCompressibleType,
  MIN_COMPRESS_BYTES,
  pickEncoding,
  restoreEtags,
} from './compression.ts'

type Handler = (req: IncomingMessage, res: ServerResponse) => void

let server: Server | undefined

afterEach(async () => {
  const running = server
  server = undefined
  if (!running) return
  running.closeAllConnections()
  await new Promise((resolve) => running.close(resolve))
})

async function serve(handler: Handler) {
  server = createServer((req, res) => {
    compressResponses(req, res)
    handler(req, res)
  })
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

interface Raw {
  status: number
  headers: IncomingMessage['headers']
  body: Buffer
  text: string
}

function decode(headers: IncomingMessage['headers'], body: Buffer) {
  if (headers['content-encoding'] === 'br') return brotliDecompressSync(body)
  if (headers['content-encoding'] === 'gzip') return gunzipSync(body)
  return body
}

function raw(url: string, headers: Record<string, string> = {}, method = 'GET') {
  return new Promise<Raw>((resolve, reject) => {
    const req = request(url, { method, headers }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('end', () => {
        const body = Buffer.concat(chunks)
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          body,
          text: decode(res.headers, body).toString('utf8'),
        })
      })
    })
    req.on('error', reject)
    req.end()
  })
}

const BIG_JS = `export const icons = [${Array.from({ length: 4000 }, (_, i) => `"icon-${i}"`).join(',')}]\n`
const SMALL_JSON = JSON.stringify({ ok: true })
const BROWSER = { 'accept-encoding': 'gzip, deflate, br, zstd' }

function sendBody(res: ServerResponse, type: string, body: string | Buffer, extra: Record<string, string> = {}) {
  res.writeHead(200, { 'content-type': type, 'content-length': String(Buffer.byteLength(body)), ...extra })
  res.end(body)
}

describe('挑编码', () => {
  it('优先 br，其次 gzip，q=0 的不算', () => {
    expect(pickEncoding('gzip, deflate, br, zstd')).toBe('br')
    expect(pickEncoding('gzip, deflate')).toBe('gzip')
    expect(pickEncoding('br;q=0, gzip')).toBe('gzip')
    expect(pickEncoding('identity')).toBeUndefined()
    expect(pickEncoding('*')).toBe('br')
    expect(pickEncoding(undefined)).toBeUndefined()
  })

  it('只压文本类，不压事件推送和媒体', () => {
    for (const type of [
      'text/javascript',
      'application/javascript; charset=utf-8',
      'text/css',
      'text/html; charset=utf-8',
      'application/json',
      'application/manifest+json',
      'image/svg+xml',
    ]) {
      expect(isCompressibleType(type)).toBe(true)
    }
    for (const type of [
      'text/event-stream',
      'video/mp4',
      'audio/mpeg',
      'image/png',
      'font/woff2',
      'application/octet-stream',
      undefined,
    ]) {
      expect(isCompressibleType(type)).toBe(false)
    }
  })

  it('强 ETag 换成带后缀的弱 ETag，回来的时候还原；本来就弱的不动', () => {
    expect(compressedEtag('"abc"')).toBe('W/"abc-z"')
    expect(compressedEtag('W/"abc"')).toBe('W/"abc"')
    expect(restoreEtags('W/"abc-z"')).toBe('"abc"')
    expect(restoreEtags('W/"abc-z", "def"')).toBe('"abc", "def"')
    expect(restoreEtags('W/"abc"')).toBe('W/"abc"')
  })
})

describe('压缩响应', () => {
  it('大的 js 用 br 边传边压，去掉原长度，加上 Vary', async () => {
    const url = await serve((_req, res) => sendBody(res, 'text/javascript', BIG_JS, { vary: 'Origin' }))
    const res = await raw(url, BROWSER)
    expect(res.headers['content-encoding']).toBe('br')
    expect(res.headers.vary).toBe('Origin, Accept-Encoding')
    expect(res.headers['content-length']).toBeUndefined()
    expect(res.body.length).toBeLessThan(BIG_JS.length / 4)
    expect(res.text).toBe(BIG_JS)
  })

  it('只说能收 gzip 时用 gzip', async () => {
    const url = await serve((_req, res) => sendBody(res, 'text/css', BIG_JS))
    const res = await raw(url, { 'accept-encoding': 'gzip' })
    expect(res.headers['content-encoding']).toBe('gzip')
    expect(res.text).toBe(BIG_JS)
  })

  it('没说能收压缩的、HEAD 请求原样返回', async () => {
    const url = await serve((_req, res) => sendBody(res, 'text/javascript', BIG_JS))
    const plain = await raw(url)
    expect(plain.headers['content-encoding']).toBeUndefined()
    expect(plain.headers['content-length']).toBe(String(BIG_JS.length))
    const head = await raw(url, BROWSER, 'HEAD')
    expect(head.headers['content-encoding']).toBeUndefined()
    expect(head.headers['content-length']).toBe(String(BIG_JS.length))
  })

  it(`小于 ${MIN_COMPRESS_BYTES} 字节的不压，不论有没有写长度`, async () => {
    const url = await serve((req, res) => {
      if (req.url === '/implicit') {
        res.setHeader('content-type', 'application/json')
        return res.end(SMALL_JSON)
      }
      sendBody(res, 'application/json', SMALL_JSON)
    })
    for (const path of ['/', '/implicit']) {
      const res = await raw(`${url}${path}`, BROWSER)
      expect(res.headers['content-encoding']).toBeUndefined()
      expect(res.text).toBe(SMALL_JSON)
    }
  })

  it('没写长度、一次 end 的大响应也压', async () => {
    const url = await serve((_req, res) => {
      res.statusCode = 200
      res.setHeader('content-type', 'application/javascript')
      res.end(BIG_JS)
    })
    const res = await raw(url, BROWSER)
    expect(res.headers['content-encoding']).toBe('br')
    expect(res.text).toBe(BIG_JS)
  })

  it('视频、音频、图片、字体原样返回', async () => {
    const bytes = Buffer.alloc(64 * 1024, 7)
    const url = await serve((req, res) => sendBody(res, req.url?.slice(1).replace('-', '/') ?? '', bytes))
    for (const type of ['video-mp4', 'audio-mpeg', 'image-png', 'font-woff2']) {
      const res = await raw(`${url}/${type}`, BROWSER)
      expect(res.headers['content-encoding']).toBeUndefined()
      expect(res.headers['content-length']).toBe(String(bytes.length))
      expect(res.body.equals(bytes)).toBe(true)
    }
  })

  it('Range 请求原样返回，哪怕回的是整段文本', async () => {
    const url = await serve((req, res) => {
      if (req.headers.range === 'bytes=0-99') {
        res.writeHead(206, {
          'content-type': 'text/javascript',
          'content-range': `bytes 0-99/${BIG_JS.length}`,
          'content-length': '100',
        })
        return res.end(BIG_JS.slice(0, 100))
      }
      sendBody(res, 'text/javascript', BIG_JS)
    })
    const partial = await raw(url, { ...BROWSER, range: 'bytes=0-99' })
    expect(partial.status).toBe(206)
    expect(partial.headers['content-encoding']).toBeUndefined()
    expect(partial.text).toBe(BIG_JS.slice(0, 100))
    const whole = await raw(url, { ...BROWSER, range: 'bytes=0-' })
    expect(whole.headers['content-encoding']).toBeUndefined()
    expect(whole.text).toBe(BIG_JS)
  })

  it('已经编码过的不再压', async () => {
    const gzipped = gzipSync(BIG_JS)
    const url = await serve((_req, res) => sendBody(res, 'text/javascript', gzipped, { 'content-encoding': 'gzip' }))
    const res = await raw(url, BROWSER)
    expect(res.headers['content-encoding']).toBe('gzip')
    expect(res.body.equals(gzipped)).toBe(true)
    expect(res.headers.vary).toBeUndefined()
  })

  it('Cache-Control: no-transform 的不压', async () => {
    const url = await serve((_req, res) =>
      sendBody(res, 'text/javascript', BIG_JS, { 'cache-control': 'no-transform' }),
    )
    expect((await raw(url, BROWSER)).headers['content-encoding']).toBeUndefined()
  })
})

describe('ETag', () => {
  it('压缩版带弱 ETag，拿它回来校验照样 304，插件看到的是原来的 ETag', async () => {
    const seen: (string | undefined)[] = []
    const url = await serve((req, res) => {
      seen.push(req.headers['if-none-match'])
      if (req.headers['if-none-match'] === '"v1"') {
        res.writeHead(304, { etag: '"v1"' })
        return res.end()
      }
      sendBody(res, 'text/javascript', BIG_JS, { etag: '"v1"' })
    })
    const first = await raw(url, BROWSER)
    expect(first.headers.etag).toBe('W/"v1-z"')
    const again = await raw(url, { ...BROWSER, 'if-none-match': first.headers.etag ?? '' })
    expect(again.status).toBe(304)
    expect(again.headers.etag).toBe('W/"v1-z"')
    expect(seen).toEqual([undefined, '"v1"'])
    const plain = await raw(url)
    expect(plain.headers.etag).toBe('"v1"')
    expect((await raw(url, { 'if-none-match': '"v1"' })).status).toBe(304)
  })

  it('本来就是弱 ETag 的原样保留，304 照常', async () => {
    const etag = 'W/"1a-xyz"'
    const url = await serve((req, res) => {
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { etag })
        return res.end()
      }
      sendBody(res, 'text/javascript', BIG_JS, { etag })
    })
    const first = await raw(url, BROWSER)
    expect(first.headers.etag).toBe(etag)
    expect((await raw(url, { ...BROWSER, 'if-none-match': etag })).status).toBe(304)
  })
})

describe('流式响应', () => {
  it('事件推送（SSE）不压，每条马上送到', async () => {
    let finish = () => {}
    const url = await serve((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
      res.write(`data: ${'x'.repeat(2000)}\n\n`)
      finish = () => res.end()
    })
    const first = await new Promise<{ encoding: string | undefined; chunk: string }>((resolve, reject) => {
      request(url, { headers: BROWSER }, (res) => {
        res.once('data', (chunk: Buffer) =>
          resolve({ encoding: res.headers['content-encoding'], chunk: chunk.toString('utf8') }),
        )
      })
        .on('error', reject)
        .end()
    })
    finish()
    expect(first.encoding).toBeUndefined()
    expect(first.chunk.startsWith('data: x')).toBe(true)
  })

  it('没写长度的文本流压缩后也不被缓冲住，写一段就能解出一段', async () => {
    let finish = () => {}
    const url = await serve((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.write(`{"first":"${'a'.repeat(3000)}"}\n`)
      finish = () => res.end('{"done":true}\n')
    })
    for (const accept of ['br', 'gzip']) {
      const first = await new Promise<{ encoding: string | undefined; text: string }>((resolve, reject) => {
        request(url, { headers: { 'accept-encoding': accept } }, (res) => {
          const decoder = res.headers['content-encoding'] === 'br' ? createBrotliDecompress() : createGunzip()
          res.pipe(decoder)
          decoder.once('data', (chunk: Buffer) =>
            resolve({ encoding: res.headers['content-encoding'], text: chunk.toString('utf8') }),
          )
        })
          .on('error', reject)
          .end()
      })
      expect(first.encoding).toBe(accept)
      expect(first.text.startsWith('{"first":"aaa')).toBe(true)
      finish()
    }
  })

  it('连着不停地写小段也按时冲出去，不会攒到结尾', async () => {
    let timer: NodeJS.Timeout | undefined
    let finished = false
    const url = await serve((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' })
      let n = 0
      timer = setInterval(() => {
        res.write(`第 ${n++} 行 ${'x'.repeat(200)}\n`)
        if (n === 400) {
          clearInterval(timer)
          finished = true
          res.end()
        }
      }, 5)
    })
    const first = await new Promise<string>((resolve, reject) => {
      request(url, { headers: BROWSER }, (res) => {
        const decoder = createBrotliDecompress()
        res.pipe(decoder)
        decoder.once('data', (chunk: Buffer) => resolve(`${finished}:${chunk.toString('utf8')}`))
      })
        .on('error', reject)
        .end()
    })
    clearInterval(timer)
    expect(first.startsWith('false:第 0 行')).toBe(true)
  })

  it('转发式的写法（writeHead 带头、pipe 大文件、反压）内容完整', async () => {
    const body = Buffer.from(BIG_JS.repeat(40))
    const url = await serve((_req, res) => {
      res.writeHead(200, 'OK', { 'content-type': 'text/javascript', 'content-length': String(body.length) })
      Readable.from(
        Array.from({ length: Math.ceil(body.length / 16384) }, (_, i) => body.subarray(i * 16384, (i + 1) * 16384)),
      ).pipe(res)
    })
    const res = await raw(url, BROWSER)
    expect(res.headers['content-encoding']).toBe('br')
    expect(res.text).toBe(body.toString('utf8'))
  })

  it('Hono 的 JSON 和流式响应都压，内容完整', async () => {
    const app = new Hono()
    const rows = Array.from({ length: 500 }, (_, i) => ({ id: i, name: `素材 ${i}` }))
    app.get('/json', (c) => c.json({ rows }))
    app.get('/small', (c) => c.json({ ok: true }))
    app.get('/stream', () => {
      const encoder = new TextEncoder()
      const stream = new ReadableStream({
        start(controller) {
          for (let i = 0; i < 50; i++) controller.enqueue(encoder.encode(BIG_JS.slice(0, 800)))
          controller.close()
        },
      })
      return new Response(stream, { headers: { 'content-type': 'text/plain; charset=utf-8' } })
    })
    const listener = getRequestListener(app.fetch)
    const url = await serve((req, res) => listener(req, res))
    const json = await raw(`${url}/json`, BROWSER)
    expect(json.headers['content-encoding']).toBe('br')
    expect(json.headers['content-length']).toBeUndefined()
    expect(JSON.parse(json.text)).toEqual({ rows })
    const small = await raw(`${url}/small`, BROWSER)
    expect(small.headers['content-encoding']).toBeUndefined()
    expect(small.text).toBe('{"ok":true}')
    const streamed = await raw(`${url}/stream`, BROWSER)
    expect(streamed.headers['content-encoding']).toBe('br')
    expect(streamed.text).toBe(BIG_JS.slice(0, 800).repeat(50))
  })
})
