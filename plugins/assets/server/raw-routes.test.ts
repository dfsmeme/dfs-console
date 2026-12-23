import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { PassThrough, Readable } from 'node:stream'
import { text } from 'node:stream/consumers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleRawRoute, sendJson } from './raw-routes.ts'
import { tempDir, writeFile } from './testing.ts'

let dir: ReturnType<typeof tempDir>
let clip: string

beforeEach(() => {
  dir = tempDir()
  clip = path.join(dir.dir, 'clip.mp4')
  writeFile(clip, 'mp4 bytes')
})

afterEach(() => dir.remove())

function routes() {
  return {
    patchUpload: vi.fn(async (_req: IncomingMessage, res: ServerResponse, _id: string) =>
      sendJson(res, 200, { ok: true }),
    ),
    previewFile: vi.fn((_machine: string, _id: string): string | null => clip),
  }
}

async function send(method: string, pathname: string, to = routes()) {
  const req = Object.assign(Readable.from([Buffer.from('bytes')]), { method, url: pathname, headers: {} })
  const seen = { status: 0, type: '' }
  const res = Object.assign(new PassThrough(), {
    headersSent: false,
    writeHead(status: number, headers: Record<string, string>) {
      seen.status = status
      seen.type = headers['Content-Type'] ?? ''
      res.headersSent = true
      return res
    },
  })
  const handled = handleRawRoute(req as unknown as IncomingMessage, res as unknown as ServerResponse, pathname, to)
  const body = handled ? await text(res) : ''
  return { handled, ...seen, body, req, to }
}

describe('上传的 PATCH', () => {
  it('ID 解开后交给上传，结果原样回', async () => {
    const sent = await send('PATCH', '/api/uploads/upl%5F1')
    expect(sent).toMatchObject({ handled: true, status: 200, body: '{"ok":true}' })
    expect(sent.to.patchUpload.mock.calls[0]?.[2]).toBe('upl_1')
  })

  it.each(['%', '%E0%A4%A', '%FF'])('ID 是 %s 时收完正文回 400，不碰上传', async (id) => {
    const sent = await send('PATCH', `/api/uploads/${id}`)
    expect(sent).toMatchObject({ handled: true, status: 400, body: '{"error":"地址的格式不对"}' })
    expect(sent.type).toContain('application/json')
    expect(sent.req.readableEnded).toBe(true)
    expect(sent.to.patchUpload).not.toHaveBeenCalled()
  })

  it('上传自己出错仍回 500', async () => {
    const to = routes()
    to.patchUpload.mockRejectedValue(new Error('磁盘满了'))
    expect(await send('PATCH', '/api/uploads/upl_1', to)).toMatchObject({ status: 500, body: '磁盘满了' })
  })
})

describe('远程素材的预览文件', () => {
  it('机器和素材 ID 解开后发文件，没有就回 404', async () => {
    const sent = await send('GET', '/api/remote-assets/mac%201/ast%5F1/preview-file')
    expect(sent).toMatchObject({ handled: true, status: 200, type: 'video/mp4', body: 'mp4 bytes' })
    expect(sent.to.previewFile).toHaveBeenCalledWith('mac 1', 'ast_1')
    const to = routes()
    to.previewFile.mockReturnValue(null)
    expect(await send('GET', '/api/remote-assets/m/a/preview-file', to)).toMatchObject({ status: 404 })
  })

  it.each(['%/ast_1', 'mac/%E0%A4%A'])('%s 解不开时回 400，不找文件', async (ids) => {
    const sent = await send('GET', `/api/remote-assets/${ids}/preview-file`)
    expect(sent).toMatchObject({ handled: true, status: 400, body: '地址的格式不对' })
    expect(sent.to.previewFile).not.toHaveBeenCalled()
  })
})

it.each([
  ['GET', '/api/uploads/%'],
  ['POST', '/api/uploads/upl_1/pause'],
  ['POST', '/api/remote-assets/m/a/preview-file'],
  ['PATCH', '/api/assets/ast_1'],
])('%s %s 不归这里，留给后面的写保护和接口', async (method, pathname) => {
  const sent = await send(method, pathname)
  expect(sent.handled).toBe(false)
  expect(sent.status).toBe(0)
})
