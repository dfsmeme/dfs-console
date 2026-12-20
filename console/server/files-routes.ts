import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { copyOf, FILE_KINDS } from '@dfs/contracts'
import type { Hono } from 'hono'
import { z } from 'zod'
import {
  type DeleteResponse,
  type FileCardInfo,
  OPEN_RANGE_LIMIT,
  type RefsResponse,
  type RenameResponse,
  type RestoreResponse,
  type TrashListResponse,
} from '../shared/project-files.ts'
import { rawFileType } from '../shared/raw-files.ts'
import type { AppEnv } from './app.ts'
import { fileWritesCopy } from './copy/file-writes.ts'
import { filesRoutesCopy } from './copy/files-routes.ts'
import { etagMatches, listDir, readTarget, searchFiles, statEntry, weakEtag } from './file-listing.ts'
import { assetIdsOf, findRefs } from './file-refs.ts'
import type { FileSeen } from './file-seen.ts'
import {
  deleteEntries,
  emptyTrash,
  FileWriteError,
  listTrash,
  purgeBatch,
  queueWrite,
  renameEntry,
  restoreBatch,
  trashEntries,
  writablePath,
} from './file-writes.ts'
import { byteRange } from './project-files.ts'
import type { FilesHub } from './project-watch.ts'
import type { Projects } from './projects.ts'
import type { Conversations } from './threads/conversations.ts'

const SeenBody = z.union([
  z.object({ paths: z.array(z.string().max(4096)).min(1).max(500) }),
  z.object({ all: z.literal(true), dir: z.string().max(4096).optional() }),
])

const PathText = z.string().min(1).max(4096)
const PathList = z.array(PathText).min(1).max(500)
const RenameBody = z.object({ path: PathText, name: z.string().max(1024) })
const DeleteBody = z.object({
  paths: PathList,
  threadId: z.string().max(200).nullable().optional(),
  permanent: z.boolean().optional(),
})
const PathsBody = z.object({ paths: PathList })
const BatchBody = z.object({ batch: z.string().max(100) })

export interface FilesRoutesDeps {
  projects: Pick<Projects, 'resolve'>
  seen: FileSeen
  hub: FilesHub
  conversations: Pick<Conversations, 'get' | 'checkAccess' | 'filesBlocked' | 'undoableTurnsTouching'>
  changed?: (projectId: string, moved?: { from: string; to: string }) => void
}

function contentDisposition(name: string) {
  const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, '_')
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`
}

export function mountFilesRoutes(app: Hono<AppEnv>, { projects, seen, hub, conversations, changed }: FilesRoutesDeps) {
  const notFound = () => copyOf(filesRoutesCopy).notFound
  const badBody = () => copyOf(filesRoutesCopy).badPath

  const write = async <T>(projectId: string, work: () => Promise<T>) => {
    const blocked = conversations.filesBlocked(projectId)
    if (blocked) throw new FileWriteError(409, copyOf(fileWritesCopy)[blocked], blocked)
    return queueWrite(projectId, async () => {
      const late = conversations.filesBlocked(projectId)
      if (late) throw new FileWriteError(409, copyOf(fileWritesCopy)[late], late)
      return work()
    })
  }

  const markSeen = (projectId: string, paths: readonly string[]) => {
    if (!paths.length) return
    seen.mark(projectId, paths)
    hub.noteSeen(projectId, paths)
  }

  app.get('/threads/:id/files/local-path', (c) => {
    if (!c.env.onHost) return c.json({ error: notFound() }, 404)
    const thread = conversations.get(c.req.param('id'))
    conversations.checkAccess(thread)
    if (thread.projectId !== c.req.query('project')) return c.json({ error: notFound() }, 404)
    const project = projects.resolve(thread.projectId)
    const target = readTarget(project.dir, c.req.query('path') ?? '')
    if (!target.ok || !target.stat.isFile() || target.file !== join(project.dir, target.rel))
      return c.json({ error: notFound() }, 404)
    c.header('cache-control', 'no-store')
    return c.json({ dir: project.dir })
  })

  app.get('/projects/:id/files/list', (c) => {
    const project = projects.resolve(c.req.param('id'))
    const dir = c.req.query('dir') ?? ''
    const listed = listDir(project.dir, dir, hub.markOf(project.id))
    if (!listed.ok)
      return c.json({ error: listed.reason === 'bad' ? copyOf(filesRoutesCopy).badPath : notFound() }, 404)
    hub.noteListed(project.id, listed.list.dir)
    const body = JSON.stringify(listed.list)
    const etag = weakEtag(createHash('sha1').update(body).digest('base64url').slice(0, 16))
    const headers = { etag, 'cache-control': 'private, no-cache' }
    if (etagMatches(c.req.header('if-none-match'), etag)) return c.body(null, 304, headers)
    return c.body(body, 200, { ...headers, 'content-type': 'application/json; charset=utf-8' })
  })

  app.get('/projects/:id/files/search', (c) => {
    const project = projects.resolve(c.req.param('id'))
    const type = c.req.query('type') ?? ''
    const kind = (FILE_KINDS as readonly string[]).includes(type) ? type : null
    return c.json(
      searchFiles(project.dir, c.req.query('q') ?? '', kind, hub.markOf(project.id), c.req.query('marked') === '1'),
    )
  })

  app.get('/projects/:id/files/stat', (c) => {
    const project = projects.resolve(c.req.param('id'))
    const entry = statEntry(project.dir, c.req.query('path') ?? '', hub.markOf(project.id))
    return entry ? c.json(entry) : c.json({ error: notFound() }, 404)
  })

  app.post('/projects/:id/files/seen', async (c) => {
    const project = projects.resolve(c.req.param('id'))
    const body = SeenBody.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: copyOf(filesRoutesCopy).badPath }, 400)
    let paths: string[]
    if ('all' in body.data) {
      const dir = body.data.dir ?? ''
      if (dir && !readTarget(project.dir, dir).ok) return c.json({ error: notFound() }, 404)
      paths = [dir]
    } else {
      paths = []
      for (const path of body.data.paths) {
        const target = readTarget(project.dir, path)
        if (target.ok) paths.push(target.rel)
      }
    }
    if (paths.length) {
      seen.mark(project.id, paths)
      hub.noteSeen(project.id, paths)
    }
    return c.json({ ok: true, paths })
  })

  app.get('/projects/:id/files/raw', (c) => {
    const project = projects.resolve(c.req.param('id'))
    const target = readTarget(project.dir, c.req.query('path') ?? '')
    if (!target.ok || !target.stat.isFile()) return c.json({ error: notFound() }, 404)
    const download = c.req.query('download') === '1'
    const type = download ? 'application/octet-stream' : rawFileType(target.file)
    if (!type) return c.json({ error: copyOf(filesRoutesCopy).cantOpen }, 415)
    const size = target.stat.size
    const etag = weakEtag(size, target.stat.mtimeMs)
    const headers: Record<string, string> = {
      'content-type': type,
      'cache-control': 'private, no-cache',
      'accept-ranges': 'bytes',
      'content-security-policy': 'sandbox',
      'x-content-type-options': 'nosniff',
      etag,
    }
    if (download) headers['content-disposition'] = contentDisposition(target.rel.slice(target.rel.lastIndexOf('/') + 1))
    if (etagMatches(c.req.header('if-none-match'), etag)) return c.body(null, 304, headers)
    const ifRange = c.req.header('if-range')
    const useRange = !ifRange || etagMatches(ifRange, etag)
    const range = useRange ? byteRange(c.req.header('range'), size, OPEN_RANGE_LIMIT) : null
    if (range === 'invalid') return c.body(null, 416, { ...headers, 'content-range': `bytes */${size}` })
    const { start, end } = range ?? { start: 0, end: size - 1 }
    const length = Math.max(0, end - start + 1)
    if (range) headers['content-range'] = `bytes ${start}-${end}/${size}`
    headers['content-length'] = String(length)
    if (c.req.method === 'HEAD' || length === 0) return c.body(null, range ? 206 : 200, headers)
    const stream = Readable.toWeb(createReadStream(target.file, { start, end })) as ReadableStream
    return c.body(stream, range ? 206 : 200, headers)
  })

  app.post('/projects/:id/files/rename', async (c) => {
    const project = projects.resolve(c.req.param('id'))
    const body = RenameBody.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: badBody() }, 400)
    const { from, path } = await write(project.id, async () => ({
      from: writablePath(project.dir, body.data.path).rel,
      path: await renameEntry(project.dir, body.data.path, body.data.name),
    }))
    markSeen(project.id, [path])
    changed?.(project.id, { from, to: path })
    return c.json({ ok: true, path } satisfies RenameResponse)
  })

  app.post('/projects/:id/files/delete', async (c) => {
    const project = projects.resolve(c.req.param('id'))
    const body = DeleteBody.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: badBody() }, 400)
    const { paths, permanent, threadId } = body.data
    if (permanent) {
      await write(project.id, () => deleteEntries(project.dir, paths))
      changed?.(project.id)
      return c.json({ ok: true, batch: null } satisfies DeleteResponse)
    }
    const batch = await write(project.id, () => trashEntries(project.dir, paths, threadId ?? null))
    if (batch === 'cross-device')
      return c.json({
        ok: false,
        crossDevice: true,
        error: copyOf(fileWritesCopy).crossDevice,
      } satisfies DeleteResponse)
    changed?.(project.id)
    return c.json({ ok: true, batch } satisfies DeleteResponse)
  })

  app.post('/projects/:id/files/refs', async (c) => {
    const project = projects.resolve(c.req.param('id'))
    const body = PathsBody.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: badBody() }, 400)
    const paths = body.data.paths.map((path) => writablePath(project.dir, path).rel)
    const found = findRefs(project.dir, paths)
    const turns = conversations.undoableTurnsTouching(project.id, paths)
    return c.json({ ...found, turns } satisfies RefsResponse)
  })

  app.post('/projects/:id/files/cards', async (c) => {
    const project = projects.resolve(c.req.param('id'))
    const body = PathsBody.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: badBody() }, 400)
    const assets = assetIdsOf(project.dir)
    const cards: FileCardInfo[] = []
    for (const path of body.data.paths) {
      const entry = statEntry(project.dir, path, null)
      if (!entry) continue
      cards.push({
        path: entry.path,
        name: entry.name,
        kind: entry.kind === 'dir' ? 'dir' : 'file',
        type: entry.type,
        size: entry.size,
        mtimeMs: entry.mtimeMs,
        assetId: assets.get(entry.path) ?? null,
      })
    }
    return c.json({ cards })
  })

  app.get('/projects/:id/files/trash', (c) => {
    const project = projects.resolve(c.req.param('id'))
    return c.json({ batches: listTrash(project.dir) } satisfies TrashListResponse)
  })

  app.post('/projects/:id/files/trash/restore', async (c) => {
    const project = projects.resolve(c.req.param('id'))
    const body = BatchBody.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: badBody() }, 400)
    const paths = await write(project.id, () => restoreBatch(project.dir, body.data.batch))
    markSeen(project.id, paths)
    changed?.(project.id)
    return c.json({ ok: true, paths } satisfies RestoreResponse)
  })

  app.post('/projects/:id/files/trash/purge', async (c) => {
    const project = projects.resolve(c.req.param('id'))
    const body = BatchBody.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: badBody() }, 400)
    await queueWrite(project.id, async () => purgeBatch(project.dir, body.data.batch))
    return c.json({ ok: true })
  })

  app.post('/projects/:id/files/trash/empty', async (c) => {
    const project = projects.resolve(c.req.param('id'))
    await queueWrite(project.id, async () => emptyTrash(project.dir))
    return c.json({ ok: true })
  })
}
