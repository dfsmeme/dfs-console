import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { copyOf } from '@dfs/contracts'
import { mainCopy } from './copy/main.ts'
import { sendFile } from './files.ts'
import { drain } from './uploads.ts'

const UPLOAD_ROUTE = /^\/api\/uploads\/([^/]+)$/
const REMOTE_PREVIEW_ROUTE = /^\/api\/remote-assets\/([^/]+)\/([^/]+)\/preview-file$/

export interface RawRoutes {
  patchUpload(req: IncomingMessage, res: ServerResponse, id: string): Promise<void>
  previewFile(machine: string, id: string): string | null
}

export function sendJson(res: ServerResponse, status: number, body: unknown) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(text),
  })
  res.end(text)
}

export function sendText(res: ServerResponse, status: number, text: string) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(text)
}

export function fail(res: ServerResponse, error: Error) {
  if (!res.headersSent) sendText(res, 500, error.message)
  else res.destroy()
}

export function decodeSegment(segment: string) {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

async function patch(req: IncomingMessage, res: ServerResponse, segment: string, routes: RawRoutes) {
  const id = decodeSegment(segment)
  if (id !== null) return routes.patchUpload(req, res, id)
  await drain(req)
  sendJson(res, 400, { error: copyOf(mainCopy).badPath })
}

async function preview(
  req: IncomingMessage,
  res: ServerResponse,
  segments: [machine: string, id: string],
  routes: RawRoutes,
) {
  const machine = decodeSegment(segments[0])
  const id = decodeSegment(segments[1])
  if (machine === null || id === null) return sendText(res, 400, copyOf(mainCopy).badPath)
  const found = routes.previewFile(machine, id)
  if (!found) return sendText(res, 404, copyOf(mainCopy).noSuchAsset)
  await sendFile(req, res, found, { mimeType: 'video/mp4', etag: `r-${path.basename(found)}`, immutable: false })
}

export function handleRawRoute(req: IncomingMessage, res: ServerResponse, pathname: string, routes: RawRoutes) {
  const upload = req.method === 'PATCH' ? UPLOAD_ROUTE.exec(pathname) : null
  const remote = req.method === 'GET' ? REMOTE_PREVIEW_ROUTE.exec(pathname) : null
  const handled = upload?.[1]
    ? patch(req, res, upload[1], routes)
    : remote?.[1] && remote[2]
      ? preview(req, res, [remote[1], remote[2]], routes)
      : null
  handled?.catch((error: Error) => fail(res, error))
  return handled !== null
}
