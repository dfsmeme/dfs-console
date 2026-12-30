import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseRange } from '@dfs/plugin-server/range'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { decodeSegments, OPEN_RANGE_CHUNK_BYTES, resolvePublicPath, sendFile } from './static.ts'

let root: string
let publicDir: string

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'editor-static-'))
  publicDir = path.join(root, 'public')
  mkdirSync(path.join(publicDir, 'intro', 'clips'), { recursive: true })
  writeFileSync(path.join(publicDir, 'intro', 'clips', 'a b.mp4'), 'video')
  writeFileSync(path.join(publicDir, 'font.ttf'), 'font')
  writeFileSync(path.join(root, 'secret.txt'), 'secret')
  mkdirSync(path.join(root, 'outside'))
  writeFileSync(path.join(root, 'outside', 'x.mp4'), 'x')
  symlinkSync(path.join(root, 'secret.txt'), path.join(publicDir, 'leak.txt'))
  symlinkSync(path.join(root, 'outside'), path.join(publicDir, 'linked'))
  symlinkSync(path.join(publicDir, 'font.ttf'), path.join(publicDir, 'alias.ttf'))
})

afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('decodeSegments', () => {
  it('逐段解码', () => {
    expect(decodeSegments('intro/clips/a%20b.mp4')).toEqual(['intro', 'clips', 'a b.mp4'])
  })

  it.each([
    ['..', '../secret.txt'],
    ['编码的 ..', '%2e%2e/secret.txt'],
    ['.', './font.ttf'],
    ['空段', 'intro//clips'],
    ['开头的 /', '/font.ttf'],
    ['编码的 /', 'intro%2F..%2F..%2Fsecret.txt'],
    ['编码的 \\', '..%5Csecret.txt'],
    ['NUL', 'font.ttf%00.png'],
    ['坏的编码', '%E0%A4%A'],
    ['空路径', ''],
  ])('拒绝%s', (_, raw) => {
    expect(decodeSegments(raw)).toBeNull()
  })
})

describe('resolvePublicPath', () => {
  it('找到 public 里的文件', async () => {
    const result = await resolvePublicPath(publicDir, 'intro/clips/a%20b.mp4')
    expect(result).toEqual({
      ok: true,
      rel: 'intro/clips/a b.mp4',
      file: path.join(publicDir, 'intro', 'clips', 'a b.mp4'),
    })
  })

  it('路径不合法时 400', async () => {
    expect(await resolvePublicPath(publicDir, '../secret.txt')).toMatchObject({ ok: false, status: 400 })
  })

  it('文件不存在时 404', async () => {
    expect(await resolvePublicPath(publicDir, 'nope.mp4')).toMatchObject({ ok: false, status: 404 })
  })

  it('符号链接指到 public 外面时拒绝', async () => {
    expect(await resolvePublicPath(publicDir, 'leak.txt')).toMatchObject({ ok: false, status: 400 })
    expect(await resolvePublicPath(publicDir, 'linked/x.mp4')).toMatchObject({ ok: false, status: 400 })
  })

  it('符号链接还在 public 里时放行', async () => {
    expect(await resolvePublicPath(publicDir, 'alias.ttf')).toMatchObject({ ok: true, rel: 'alias.ttf' })
  })
})

describe('parseRange', () => {
  it('没有 Range 时返回整个文件', () => {
    expect(parseRange(undefined, 100)).toEqual({ kind: 'full' })
  })

  it.each([
    ['bytes=0-9', { kind: 'partial', start: 0, end: 9 }],
    ['bytes=90-', { kind: 'partial', start: 90, end: 99 }],
    ['bytes=-10', { kind: 'partial', start: 90, end: 99 }],
    ['bytes=-500', { kind: 'partial', start: 0, end: 99 }],
    ['bytes=50-500', { kind: 'partial', start: 50, end: 99 }],
    ['bytes=99-99', { kind: 'partial', start: 99, end: 99 }],
  ])('%s', (header, expected) => {
    expect(parseRange(header, 100)).toEqual(expected)
  })

  it.each(['bytes=100-', 'bytes=200-300', 'bytes=10-5', 'bytes=-0'])('%s 无法满足', (header) => {
    expect(parseRange(header, 100)).toEqual({ kind: 'unsatisfiable' })
  })

  it.each(['items=0-1', 'bytes=0-1,5-6', 'bytes=-', 'garbage'])('看不懂的 %s 按整个文件返回', (header) => {
    expect(parseRange(header, 100)).toEqual({ kind: 'full' })
  })

  it.each([
    ['bytes=0-', { kind: 'partial', start: 0, end: 9 }],
    ['bytes=95-', { kind: 'partial', start: 95, end: 99 }],
    ['bytes=0-49', { kind: 'partial', start: 0, end: 49 }],
    ['bytes=-30', { kind: 'partial', start: 70, end: 99 }],
  ])('只截短不写结尾的 %s', (header, expected) => {
    expect(parseRange(header, 100, 10)).toEqual(expected)
  })
})

describe('sendFile', () => {
  const size = OPEN_RANGE_CHUNK_BYTES * 2 + 100
  let server: Server
  let url: string

  beforeAll(async () => {
    const file = path.join(root, 'long.wav')
    writeFileSync(file, Buffer.alloc(size, 1))
    server = createServer((req, res) => {
      sendFile(req, res, req.url === '/gone.mp4' ? path.join(root, 'gone.mp4') : file)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/long.wav`
  })

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

  it('不写结尾的 Range 一次只回一段且不进浏览器缓存，浏览器读完就放开连接', async () => {
    const first = await fetch(url, { headers: { range: 'bytes=0-' } })
    expect(first.status).toBe(206)
    expect(first.headers.get('content-range')).toBe(`bytes 0-${OPEN_RANGE_CHUNK_BYTES - 1}/${size}`)
    expect(first.headers.get('cache-control')).toBe('no-store')
    expect((await first.arrayBuffer()).byteLength).toBe(OPEN_RANGE_CHUNK_BYTES)

    const last = await fetch(url, { headers: { range: `bytes=${OPEN_RANGE_CHUNK_BYTES * 2}-` } })
    expect(last.headers.get('content-range')).toBe(`bytes ${OPEN_RANGE_CHUNK_BYTES * 2}-${size - 1}/${size}`)
    expect((await last.arrayBuffer()).byteLength).toBe(100)
  })

  it('写了结尾的 Range 和不带 Range 的请求照常整段返回', async () => {
    const explicit = await fetch(url, { headers: { range: `bytes=0-${size - 1}` } })
    expect(explicit.headers.get('content-range')).toBe(`bytes 0-${size - 1}/${size}`)
    expect((await explicit.arrayBuffer()).byteLength).toBe(size)

    const whole = await fetch(url)
    expect(whole.status).toBe(200)
    expect(whole.headers.get('cache-control')).toBe('no-cache')
    expect((await whole.arrayBuffer()).byteLength).toBe(size)
  })

  it('文件不在时回 204、不让缓存：浏览器不把它记成控制台错误，播放器自己报"找不到"', async () => {
    const gone = await fetch(url.replace('long.wav', 'gone.mp4'), { headers: { range: 'bytes=0-' } })
    expect(gone.status).toBe(204)
    expect(gone.headers.get('cache-control')).toBe('no-store')
    expect((await gone.arrayBuffer()).byteLength).toBe(0)
  })
})
