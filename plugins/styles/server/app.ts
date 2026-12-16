import { statSync } from 'node:fs'
import {
  copyOf,
  HostEvent,
  LANGUAGE_CHANGED_EVENT,
  listSeparator,
  STYLE_COVER_BYTES_LIMIT,
  STYLE_TIERS,
  setAmbientLanguage,
} from '@dfs/contracts'
import { agentLanguageMiddleware } from '@dfs/plugin-server/agent-language'
import { WorkTracker } from '@dfs/plugin-server/work'
import { Hono } from 'hono'
import {
  type AdoptBody,
  type CompareResponse,
  type CurationResponse,
  type CurationThreadResult,
  type CurationThreadState,
  type DraftResult,
  type DraftThread,
  EXAMPLE_BYTES_LIMIT,
  type ExampleEdit,
  type FileKind,
  type HistoryResponse,
  IMPORT_CHOICES,
  type ImportChoice,
  type ImportResult,
  type MaterialText,
  PACKAGE_BYTES_LIMIT,
  type PackageResult,
  PROPOSAL_STATUSES,
  type ProposalResult,
  type ProposalStatus,
  type ProposalsResponse,
  type StagesResponse,
  type StyleResult,
  type StylesResponse,
  TEXT_VIEW_BYTES_LIMIT,
} from '../shared/api.ts'
import { sectionList } from '../shared/sections.ts'
import { readHead } from './blobs.ts'
import { appCopy } from './copy/app.ts'
import { type DraftSide, type Drafts, NO_DRAFT } from './drafts.ts'
import { effectRoutes } from './effects/routes.ts'
import type { EffectService } from './effects/service.ts'
import { contentDisposition, exportStyle } from './exporter.ts'
import { contentTypeOf, decodeText, exampleKindOf, extensionOf, kindByName } from './files.ts'
import type { MaterialRecord } from './history.ts'
import type { Importer } from './importer.ts'
import {
  BRAND_NOT_BOOLEAN,
  COVER_TOO_BIG,
  examplesProblem,
  type Library,
  type StoredFile,
  sectionsProblem,
} from './library.ts'
import type { Thumb } from './media.ts'
import { type ProjectStyle, projectStyleRoutes } from './project-style.ts'
import { type Shelf, shelfRoutes } from './shelf.ts'
import { swatchOf } from './shown-cover.ts'
import { FILE_HEADERS, fileResponse, receiveFile, TooBig } from './transfer.ts'

export interface AppDeps {
  library: Library
  drafts: Drafts
  importer: Importer
  stages: { list: () => Promise<StagesResponse> }
  shelf: Shelf
  projectStyle?: ProjectStyle
  threads?: { threadState: (threadId: string) => Promise<CurationThreadState | null> }
  effects?: EffectService | null
  media: {
    coverFrom: (hash: string, kind: 'image' | 'video') => Promise<Buffer | null>
    thumb: (hash: string, kind: 'image' | 'video', wanted: number) => Thumb
  }
  work?: WorkTracker
}

const NO_CACHE = { 'Cache-Control': 'no-store' }
const THUMB_RETRY_S = '1'
const SHOWN = 'private, no-cache'

function bytesResponse(body: Uint8Array | string, type: string, etag: string, ifNoneMatch: string | undefined) {
  const quoted = `"${etag}"`
  const headers = { ...FILE_HEADERS, ETag: quoted, 'Cache-Control': SHOWN, 'Content-Type': type }
  if (ifNoneMatch === quoted) return new Response(null, { status: 304, headers })
  return new Response(body, { headers })
}
const NO_VERSION = (): string => copyOf(appCopy).needVersion
const DRAFT_SIDES: readonly DraftSide[] = ['originals', 'materials']
export const CURATING = (): string => copyOf(appCopy).curating
export const PACKAGE_TOO_BIG = (): string => copyOf(appCopy).packageTooLarge(PACKAGE_BYTES_LIMIT / 1_000_000)
export const EXAMPLE_TOO_BIG = (): string => copyOf(appCopy).exampleTooLarge(EXAMPLE_BYTES_LIMIT / 1_000_000)
export const EXAMPLE_NOT_MEDIA = (): string => copyOf(appCopy).exampleKind

function invalid(error: string): StyleResult {
  return { ok: false, reason: 'invalid', error }
}

function versionOf(value: unknown) {
  const version = typeof value === 'string' ? Number(value) : value
  return typeof version === 'number' && Number.isInteger(version) && version > 0 ? version : null
}

export function tailPath(pathname: string, marker: string) {
  const at = pathname.indexOf(marker)
  if (at < 0) return null
  try {
    return pathname
      .slice(at + marker.length)
      .split('/')
      .map((part) => decodeURIComponent(part))
      .join('/')
  } catch {
    return null
  }
}

function stored(file: MaterialRecord | null) {
  return file
    ? { path: file.path, hash: file.blob, size: file.size, kind: file.kind, type: contentTypeOf(file.path, file.kind) }
    : null
}

function draftThreadOf(body: Record<string, unknown> | null): DraftThread | null {
  const pick = (key: string, limit: number) => {
    const value = body?.[key]
    return typeof value === 'string' && value.trim() && value.length <= limit ? value.trim() : null
  }
  const id = pick('threadId', 200)
  const title = pick('title', 200)
  const link = pick('link', 2000)
  return id && title && link ? { id, title, link } : null
}

export function createApp({
  library,
  drafts,
  importer,
  stages,
  shelf,
  projectStyle,
  threads,
  media,
  effects,
  work = new WorkTracker(),
}: AppDeps) {
  const app = new Hono().basePath('/api')
  app.use(agentLanguageMiddleware)
  app.use(work.writes('/api/work'))
  app.get('/work', work.route())
  const blobs = library.blobs

  const missing = (id: string): StyleResult => ({ ok: false, reason: 'missing', error: copyOf(appCopy).noStyle(id) })

  const materialResponse = (
    file: (StoredFile & { path: string; kind: FileKind }) | null,
    text: boolean,
    range: string | undefined,
    ifNoneMatch: string | undefined,
  ) => {
    if (!file) return Response.json({ ok: false, error: copyOf(appCopy).noFile }, { status: 404, headers: NO_CACHE })
    if (text) {
      const textual = file.kind === 'text' || file.kind === 'markdown' || extensionOf(file.path) === 'svg'
      if (!textual)
        return Response.json({ ok: false, error: copyOf(appCopy).notText } satisfies MaterialText, {
          headers: NO_CACHE,
        })
      const head = readHead(blobs.file(file.hash), Math.min(file.size, TEXT_VIEW_BYTES_LIMIT))
      const body: MaterialText = {
        ok: true,
        text: decodeText(head).text,
        truncated: file.size > TEXT_VIEW_BYTES_LIMIT,
      }
      return Response.json(body, {
        headers: { 'Cache-Control': 'private, max-age=31536000, immutable', ETag: `"${file.hash}-text"` },
      })
    }
    return fileResponse({
      file: blobs.file(file.hash),
      size: file.size,
      type: file.type,
      etag: file.hash,
      range,
      ifNoneMatch,
    })
  }

  const coverResponse = (cover: StoredFile | null, ifNoneMatch: string | undefined) => {
    if (!cover) return Response.json({ error: copyOf(appCopy).noCover }, { status: 404, headers: NO_CACHE })
    return fileResponse({
      file: blobs.file(cover.hash),
      size: cover.size,
      type: cover.type,
      etag: cover.hash,
      ifNoneMatch,
      cache: 'private, no-cache',
    })
  }

  const sectionsOf = async (id: string) => {
    const style = library.detail(id)
    return sectionList((await stages.list()).stages, Object.keys(style?.sections ?? {}))
  }

  app.get('/health', (c) => c.json({ ok: true }))
  app.post('/host-events', async (c) => {
    const event = HostEvent.safeParse(await c.req.json().catch(() => null))
    if (!event.success) return c.json({ error: 'bad event' }, 400)
    if (event.data.type === LANGUAGE_CHANGED_EVENT) setAmbientLanguage(event.data.language)
    return c.json({ ok: true })
  })

  app.get('/stages', async (c) => c.json(await stages.list(), 200, NO_CACHE))

  app.get('/styles', (c) =>
    c.json({ styles: library.list(), drafts: drafts.briefs() } satisfies StylesResponse, 200, NO_CACHE),
  )

  app.post('/styles', async (c) => c.json(library.create(await c.req.json().catch(() => null)), 200, NO_CACHE))

  app.get('/styles/:id', (c) => {
    const id = c.req.param('id')
    const style = library.detail(id)
    if (style) return c.json({ ok: true, style }, 200, NO_CACHE)
    const draft = drafts.detail(id)
    if (!draft) return c.json(missing(id), 200, NO_CACHE)
    return c.json(
      { ok: false, reason: 'curating', error: copyOf(appCopy).curatingName(draft.name, CURATING()), curating: true },
      200,
      NO_CACHE,
    )
  })

  app.put('/styles/:id', async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    const version = versionOf(body?.version)
    if (typeof body?.name !== 'string') return c.json(invalid(copyOf(appCopy).needName))
    if (typeof body.brand !== 'boolean') return c.json(invalid(BRAND_NOT_BOOLEAN()))
    const sections =
      body.sections && typeof body.sections === 'object' ? (body.sections as Record<string, unknown>) : {}
    const examples = Array.isArray(body.examples) ? body.examples : []
    const problem = sectionsProblem(sections) ?? examplesProblem(examples)
    if (problem) return c.json(invalid(problem))
    if (version === null) return c.json(invalid(NO_VERSION()))
    const change = {
      name: body.name,
      brand: body.brand,
      sections: sections as Record<string, string>,
      examples: examples as ExampleEdit[],
    }
    return c.json(library.update(c.req.param('id'), change, version), 200, NO_CACHE)
  })

  app.delete('/styles/:id', (c) => {
    const version = versionOf(c.req.query('version'))
    if (version === null) return c.json(invalid(NO_VERSION()))
    return c.json(library.remove(c.req.param('id'), version), 200, NO_CACHE)
  })

  app.post('/styles/:id/copy', (c) => c.json(library.copy(c.req.param('id')), 200, NO_CACHE))

  app.get('/styles/:id/cover', (c) => coverResponse(library.cover(c.req.param('id')), c.req.header('if-none-match')))

  app.get('/styles/:id/shown-cover', async (c) => {
    const sources = library.shownCoverSources(c.req.param('id'))
    const ifNoneMatch = c.req.header('if-none-match')
    if (!sources) return new Response(null, { status: 204, headers: NO_CACHE })
    if (sources.cover) return coverResponse(sources.cover, ifNoneMatch)
    for (const example of sources.examples) {
      if (example.kind === 'image')
        return fileResponse({
          file: blobs.file(example.hash),
          ...example,
          etag: example.hash,
          ifNoneMatch,
          cache: SHOWN,
        })
      const frame = await media.coverFrom(example.hash, 'video')
      if (frame) return bytesResponse(frame, 'image/jpeg', `frame-${example.hash}`, ifNoneMatch)
    }
    const swatch = swatchOf(sources.name, sources.look)
    if (swatch) return bytesResponse(swatch.svg, 'image/svg+xml', swatch.etag, ifNoneMatch)
    return new Response(null, { status: 204, headers: NO_CACHE })
  })

  app.put('/styles/:id/cover', async (c) => {
    const version = versionOf(c.req.query('version'))
    if (version === null) return c.json(invalid(NO_VERSION()))
    if (Number(c.req.header('content-length') ?? 0) > STYLE_COVER_BYTES_LIMIT) return c.json(invalid(COVER_TOO_BIG()))
    const bytes = new Uint8Array(await c.req.arrayBuffer())
    return c.json(library.setCover(c.req.param('id'), bytes, version), 200, NO_CACHE)
  })

  app.delete('/styles/:id/cover', (c) => {
    const version = versionOf(c.req.query('version'))
    if (version === null) return c.json(invalid(NO_VERSION()))
    return c.json(library.setCover(c.req.param('id'), null, version), 200, NO_CACHE)
  })

  app.get('/styles/:id/materials', (c) => {
    const id = c.req.param('id')
    if (!library.has(id)) return c.json(missing(id), 200, NO_CACHE)
    return c.json({ ok: true, files: library.materials(id) }, 200, NO_CACHE)
  })

  app.get('/styles/:id/materials/*', (c) => {
    const id = c.req.param('id')
    const path = tailPath(new URL(c.req.url).pathname, `/styles/${encodeURIComponent(id)}/materials/`)
    return materialResponse(
      path === null ? null : library.material(id, path),
      c.req.query('text') !== undefined,
      c.req.header('range'),
      c.req.header('if-none-match'),
    )
  })

  app.get('/styles/:id/versions', (c) => {
    const id = c.req.param('id')
    const versions = library.history(id)
    const body: HistoryResponse = versions ? { ok: true, versions } : { ok: false, error: copyOf(appCopy).noStyle(id) }
    return c.json(body, 200, NO_CACHE)
  })

  app.get('/styles/:id/versions/:version', (c) => {
    const id = c.req.param('id')
    const version = versionOf(c.req.param('version'))
    const detail = version === null ? null : library.version(id, version)
    return c.json(
      detail ? { ok: true, version: detail } : { ok: false, error: copyOf(appCopy).noVersion },
      200,
      NO_CACHE,
    )
  })

  app.get('/styles/:id/versions/:version/cover', (c) => {
    const version = versionOf(c.req.param('version'))
    const cover = version === null ? null : library.versionCover(c.req.param('id'), version)
    return coverResponse(cover, c.req.header('if-none-match'))
  })

  app.get('/styles/:id/versions/:version/materials', (c) => {
    const version = versionOf(c.req.param('version'))
    const files = version === null ? null : library.versionMaterials(c.req.param('id'), version)
    return c.json(files ? { ok: true, files } : { ok: false, error: copyOf(appCopy).noVersion }, 200, NO_CACHE)
  })

  app.get('/styles/:id/versions/:version/materials/*', (c) => {
    const id = c.req.param('id')
    const raw = c.req.param('version')
    const version = versionOf(raw)
    const path = tailPath(
      new URL(c.req.url).pathname,
      `/styles/${encodeURIComponent(id)}/versions/${encodeURIComponent(raw)}/materials/`,
    )
    return materialResponse(
      path === null || version === null ? null : library.versionMaterial(id, version, path),
      c.req.query('text') !== undefined,
      c.req.header('range'),
      c.req.header('if-none-match'),
    )
  })

  app.get('/styles/:id/compare', (c) => {
    const id = c.req.param('id')
    const from = versionOf(c.req.query('from'))
    const to = versionOf(c.req.query('to'))
    const before = from === null ? null : library.version(id, from)
    const after = to === null ? null : library.version(id, to)
    const materials = before && after ? library.compare(id, before.version, after.version) : null
    const originals = before && after ? library.compareOriginals(id, before.version, after.version) : null
    const body: CompareResponse =
      before && after && materials && originals
        ? { ok: true, from: before, to: after, materials, originals }
        : { ok: false, error: copyOf(appCopy).noVersion }
    return c.json(body, 200, NO_CACHE)
  })

  app.post('/styles/:id/restore', async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    const to = versionOf(body?.to)
    const version = versionOf(body?.version)
    if (to === null) return c.json(invalid(copyOf(appCopy).needTo))
    if (version === null) return c.json(invalid(NO_VERSION()))
    return c.json(library.restore(c.req.param('id'), to, version), 200, NO_CACHE)
  })

  app.post('/styles/:id/package', async (c) => {
    if (Number(c.req.header('content-length') ?? 0) > PACKAGE_BYTES_LIMIT)
      return c.json(invalid(PACKAGE_TOO_BIG()), 200, NO_CACHE)
    const temp = blobs.tempFile('.zip')
    try {
      await receiveFile(c.req.raw.body, temp, PACKAGE_BYTES_LIMIT)
      const name = (c.req.query('file') ?? '').trim() || 'package.zip'
      return c.json(await importer.replace(c.req.param('id'), temp, name), 200, NO_CACHE)
    } catch (error) {
      const body: PackageResult = {
        ok: false,
        reason: 'invalid',
        error: error instanceof TooBig ? PACKAGE_TOO_BIG() : (error as Error).message,
      }
      return c.json(body, 200, NO_CACHE)
    } finally {
      blobs.discard(temp)
    }
  })

  app.post('/styles/:id/package/folder', async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    if (typeof body?.path !== 'string') return c.json(invalid(copyOf(appCopy).needPath), 200, NO_CACHE)
    return c.json(await importer.replaceFolder(c.req.param('id'), body.path), 200, NO_CACHE)
  })

  app.get('/styles/:id/originals', (c) => {
    const id = c.req.param('id')
    if (!library.has(id)) return c.json(missing(id), 200, NO_CACHE)
    return c.json({ ok: true, files: library.originals(id) }, 200, NO_CACHE)
  })

  app.get('/styles/:id/originals/*', (c) => {
    const id = c.req.param('id')
    const path = tailPath(new URL(c.req.url).pathname, `/styles/${encodeURIComponent(id)}/originals/`)
    return materialResponse(
      path === null ? null : library.original(id, path),
      c.req.query('text') !== undefined,
      c.req.header('range'),
      c.req.header('if-none-match'),
    )
  })

  app.get('/styles/:id/versions/:version/originals', (c) => {
    const version = versionOf(c.req.param('version'))
    const files = version === null ? null : library.versionOriginals(c.req.param('id'), version)
    return c.json(files ? { ok: true, files } : { ok: false, error: copyOf(appCopy).noVersion }, 200, NO_CACHE)
  })

  app.get('/styles/:id/versions/:version/originals/*', (c) => {
    const id = c.req.param('id')
    const raw = c.req.param('version')
    const version = versionOf(raw)
    const path = tailPath(
      new URL(c.req.url).pathname,
      `/styles/${encodeURIComponent(id)}/versions/${encodeURIComponent(raw)}/originals/`,
    )
    return materialResponse(
      path === null || version === null ? null : library.versionOriginal(id, version, path),
      c.req.query('text') !== undefined,
      c.req.header('range'),
      c.req.header('if-none-match'),
    )
  })

  app.get('/styles/:id/curation', (c) => {
    const id = c.req.param('id')
    const style = library.detail(id)
    if (!style)
      return c.json({ ok: false, error: copyOf(appCopy).noStyle(id) } satisfies CurationResponse, 200, NO_CACHE)
    const record = library.record(id)
    const body: CurationResponse = {
      ok: true,
      version: style.version,
      record,
      mentions: library.mentions(id, record),
      originals: style.originals,
    }
    return c.json(body, 200, NO_CACHE)
  })

  app.post('/styles/:id/curation/:entry/revert', (c) => {
    const version = versionOf(c.req.query('version'))
    if (version === null) return c.json(invalid(NO_VERSION()))
    return c.json(library.revert(c.req.param('id'), c.req.param('entry'), version), 200, NO_CACHE)
  })

  app.get('/drafts/:id', (c) => {
    const draft = drafts.detail(c.req.param('id'))
    const body: DraftResult = draft ? { ok: true, draft } : { ok: false, error: NO_DRAFT() }
    return c.json(body, 200, NO_CACHE)
  })

  app.delete('/drafts/:id', (c) => c.json({ ok: drafts.abandon(c.req.param('id')) }, 200, NO_CACHE))

  app.put('/drafts/:id/thread', async (c) => {
    const thread = draftThreadOf((await c.req.json().catch(() => null)) as Record<string, unknown> | null)
    if (!thread) return c.json({ ok: false, error: copyOf(appCopy).needThread } satisfies DraftResult, 200, NO_CACHE)
    const id = c.req.param('id')
    if (!drafts.setThread(id, thread))
      return c.json({ ok: false, error: NO_DRAFT() } satisfies DraftResult, 200, NO_CACHE)
    const draft = drafts.detail(id)
    return c.json((draft ? { ok: true, draft } : { ok: false, error: NO_DRAFT() }) satisfies DraftResult, 200, NO_CACHE)
  })

  app.get('/drafts/:id/thread', async (c) => {
    const id = c.req.param('id')
    if (!drafts.has(id)) return c.json({ ok: false, error: NO_DRAFT() } satisfies CurationThreadResult, 200, NO_CACHE)
    const thread = drafts.thread(id)
    const state = thread && threads ? await threads.threadState(thread.id) : null
    return c.json({ ok: true, state } satisfies CurationThreadResult, 200, NO_CACHE)
  })

  app.get('/drafts/:id/cover', (c) => coverResponse(drafts.cover(c.req.param('id')), c.req.header('if-none-match')))

  app.get('/drafts/:id/files/:side', (c) => {
    const id = c.req.param('id')
    const side = c.req.param('side') as DraftSide
    if (!DRAFT_SIDES.includes(side) || !drafts.has(id)) return c.json({ ok: false, error: NO_DRAFT() }, 200, NO_CACHE)
    return c.json({ ok: true, files: drafts.files(id, side) }, 200, NO_CACHE)
  })

  app.get('/drafts/:id/files/:side/*', (c) => {
    const id = c.req.param('id')
    const side = c.req.param('side') as DraftSide
    const path = tailPath(new URL(c.req.url).pathname, `/drafts/${encodeURIComponent(id)}/files/${side}/`)
    return materialResponse(
      path === null || !DRAFT_SIDES.includes(side) ? null : stored(drafts.file(id, side, path)),
      c.req.query('text') !== undefined,
      c.req.header('range'),
      c.req.header('if-none-match'),
    )
  })

  app.get('/styles/:id/export', async (c) => {
    const id = c.req.param('id')
    const result = await exportStyle(library, id, await sectionsOf(id))
    if (!result.ok) return c.text(copyOf(appCopy).exportFailed(result.error), library.has(id) ? 500 : 404, NO_CACHE)
    return new Response(result.body, {
      headers: {
        ...NO_CACHE,
        'Content-Type': 'application/zip',
        'Content-Disposition': contentDisposition(result.fileName),
        'X-Content-Type-Options': 'nosniff',
        ...(result.size === null ? {} : { 'Content-Length': String(result.size) }),
      },
    })
  })

  app.post('/styles/:id/examples', async (c) => {
    const version = versionOf(c.req.query('version'))
    if (version === null) return c.json(invalid(NO_VERSION()))
    const name = (c.req.query('name') ?? '').trim().slice(0, 200)
    const kind = exampleKindOf(kindByName(name) ?? 'other')
    if (!name || !kind) return c.json(invalid(EXAMPLE_NOT_MEDIA()))
    if (Number(c.req.header('content-length') ?? 0) > EXAMPLE_BYTES_LIMIT) return c.json(invalid(EXAMPLE_TOO_BIG()))
    const temp = blobs.tempFile()
    try {
      await receiveFile(c.req.raw.body, temp, EXAMPLE_BYTES_LIMIT)
    } catch (error) {
      return c.json(invalid(error instanceof TooBig ? EXAMPLE_TOO_BIG() : (error as Error).message))
    }
    const stored = await blobs.putFile(temp)
    const example = { kind, source: 'added' as const, name, blob: stored.hash, size: stored.size }
    return c.json(library.addExample(c.req.param('id'), example, version), 200, NO_CACHE)
  })

  app.get('/styles/:id/examples/:example', (c) => {
    const example = library.example(c.req.param('id'), c.req.param('example'))
    if (!example) return c.json({ error: copyOf(appCopy).noExample }, 404, NO_CACHE)
    return fileResponse({
      file: blobs.file(example.hash),
      size: example.size,
      type: example.type,
      etag: example.hash,
      range: c.req.header('range'),
      ifNoneMatch: c.req.header('if-none-match'),
    })
  })

  app.get('/styles/:id/examples/:example/thumb', (c) => {
    const example = library.example(c.req.param('id'), c.req.param('example'))
    if (!example) return c.json({ error: copyOf(appCopy).noExample }, 404, NO_CACHE)
    const wanted = Number(c.req.query('w'))
    if (example.kind === 'audio' || !Number.isFinite(wanted) || wanted <= 0)
      return new Response(null, { status: 204, headers: NO_CACHE })
    const thumb = media.thumb(example.hash, example.kind, wanted)
    if (thumb.state === 'none') return new Response(null, { status: 204, headers: NO_CACHE })
    if (thumb.state === 'pending') return c.json({ pending: true }, 202, { ...NO_CACHE, 'Retry-After': THUMB_RETRY_S })
    return fileResponse({
      file: thumb.file,
      size: statSync(thumb.file).size,
      type: 'image/webp',
      etag: `thumb-${thumb.name}`,
      ifNoneMatch: c.req.header('if-none-match'),
      cache: SHOWN,
    })
  })

  app.delete('/styles/:id/examples/:example', (c) => {
    const version = versionOf(c.req.query('version'))
    if (version === null) return c.json(invalid(NO_VERSION()))
    return c.json(library.dropExample(c.req.param('id'), c.req.param('example'), version), 200, NO_CACHE)
  })

  app.post('/imports/folder', async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    if (typeof body?.path !== 'string')
      return c.json({ ok: false, error: copyOf(appCopy).needPath } satisfies ImportResult, 200, NO_CACHE)
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    return c.json(await importer.importFolder(body.path, name), 200, NO_CACHE)
  })

  app.post('/imports/:token', async (c) => {
    const choice = c.req.query('as') as ImportChoice
    const result: ImportResult = IMPORT_CHOICES.includes(choice)
      ? await importer.resolve(c.req.param('token'), choice, versionOf(c.req.query('version')))
      : { ok: false, error: copyOf(appCopy).badAs }
    return c.json(result, 200, NO_CACHE)
  })

  app.delete('/imports/:token', (c) => c.json({ ok: importer.cancel(c.req.param('token')) }, 200, NO_CACHE))

  app.post('/imports', async (c) => {
    if (Number(c.req.header('content-length') ?? 0) > PACKAGE_BYTES_LIMIT)
      return c.json({ ok: false, error: PACKAGE_TOO_BIG() }, 200, NO_CACHE)
    const temp = blobs.tempFile('.zip')
    try {
      await receiveFile(c.req.raw.body, temp, PACKAGE_BYTES_LIMIT)
      const name = (c.req.query('name') ?? '').trim()
      const file = (c.req.query('file') ?? '').trim() || 'package.zip'
      return c.json(await importer.import(temp, name, file), 200, NO_CACHE)
    } catch (error) {
      const message = error instanceof TooBig ? PACKAGE_TOO_BIG() : (error as Error).message
      return c.json({ ok: false, error: message }, 200, NO_CACHE)
    } finally {
      blobs.discard(temp)
    }
  })

  app.get('/proposals', (c) => {
    const status = c.req.query('status') as ProposalStatus | undefined
    if (status !== undefined && !PROPOSAL_STATUSES.includes(status))
      return c.json({
        ok: false,
        error: copyOf(appCopy).badStatus(PROPOSAL_STATUSES.join(listSeparator())),
      } satisfies ProposalsResponse)
    const styleId = c.req.query('style')
    const batch = c.req.query('batch')
    if (!styleId && !batch)
      return c.json({ ok: false, error: copyOf(appCopy).needStyleOrBatch } satisfies ProposalsResponse)
    const proposals = library.proposals({
      ...(styleId ? { styleId } : {}),
      ...(batch ? { batch } : {}),
      ...(status ? { status } : {}),
    })
    return c.json({ ok: true, proposals } satisfies ProposalsResponse, 200, NO_CACHE)
  })

  app.post('/proposals/:id/adopt', async (c) => {
    const body = (await c.req.json().catch(() => null)) as AdoptBody | null
    if (body?.text !== undefined && typeof body.text !== 'string')
      return c.json({ ok: false, error: copyOf(appCopy).needText } satisfies ProposalResult)
    if (body?.tier !== undefined && !STYLE_TIERS.includes(body.tier))
      return c.json({ ok: false, error: copyOf(appCopy).badTier } satisfies ProposalResult)
    return c.json(library.adopt(c.req.param('id'), body?.text, body?.tier) satisfies ProposalResult, 200, NO_CACHE)
  })

  app.post('/proposals/:id/reject', (c) =>
    c.json(library.reject(c.req.param('id')) satisfies ProposalResult, 200, NO_CACHE),
  )

  app.get('/proposals/:id/file', (c) => {
    const file = library.proposalFile(c.req.param('id'))
    if (!file) return c.json({ error: copyOf(appCopy).noImage }, 404, NO_CACHE)
    return fileResponse({
      file: blobs.file(file.hash),
      size: file.size,
      type: file.type,
      etag: file.hash,
      range: c.req.header('range'),
      ifNoneMatch: c.req.header('if-none-match'),
    })
  })

  app.route('/', shelfRoutes(shelf))
  if (projectStyle) app.route('/', projectStyleRoutes(projectStyle))
  if (effects) app.route('/', effectRoutes({ effects, ...(threads ? { threads } : {}) }))

  return app
}
