import { rmSync } from 'node:fs'
import type { EffectBench } from '@dfs/contracts'
import { copyOf } from '@dfs/contracts'
import { Hono } from 'hono'
import { type CurationThreadState, TEXT_VIEW_BYTES_LIMIT } from '../../shared/api.ts'
import {
  EFFECT_ORIGINALS_BYTES_LIMIT,
  type EffectCreateBody,
  type EffectDraftResult,
  type EffectFile,
  type EffectResult,
  type EffectState,
  type EffectVersionResult,
  type EffectVersionsResponse,
} from '../../shared/effects.ts'
import { readHead } from '../blobs.ts'
import { effectsRoutesCopy } from '../copy/effects/routes.ts'
import { contentTypeOf, decodeText, extensionOf, kindOf } from '../files.ts'
import { readFolder } from '../folder.ts'
import { fileResponse, receiveFile, TooBig } from '../transfer.ts'
import { readPackage } from '../zip.ts'
import { type Done, NO_EFFECT, NO_EFFECT_DRAFT } from './library.ts'
import type { EffectService } from './service.ts'

const NO_CACHE = { 'Cache-Control': 'no-store' }
const NOT_FOUND = { ok: false, error: (): string => copyOf(effectsRoutesCopy).noFile }

export interface EffectRouteDeps {
  effects: EffectService
  threads?: { threadState: (threadId: string) => Promise<CurationThreadState | null> }
}

function versionOf(value: unknown) {
  const version = typeof value === 'string' ? Number(value) : value
  return typeof version === 'number' && Number.isInteger(version) && version > 0 ? version : null
}

function tailOf(url: string, marker: string) {
  const pathname = new URL(url).pathname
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

function detailResult(result: Done<import('../../shared/effects.ts').EffectDetail>): EffectResult {
  return result.ok
    ? { ok: true, effect: result.value }
    : { ok: false, error: result.error, ...(result.current ? { current: result.current } : {}) }
}

function draftResult(result: Done<import('../../shared/effects.ts').EffectDraftDetail>): EffectDraftResult {
  return result.ok ? { ok: true, draft: result.value } : { ok: false, error: result.error }
}

function stringList(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

export function effectRoutes({ effects, threads }: EffectRouteDeps) {
  const app = new Hono()
  const { library, blobs } = effects

  const stateOf = (id: string, query: { draft?: string; v?: string }): EffectState | null => {
    if (query.draft !== undefined) return library.draft(id)?.state ?? library.get(id)?.state ?? null
    const version = versionOf(query.v)
    if (version) return library.version(id, version)?.state ?? null
    return library.get(id)?.state ?? library.draft(id)?.state ?? null
  }

  const sendFile = (file: EffectFile | null, text: boolean, range?: string, ifNoneMatch?: string) => {
    if (!file) return Response.json(NOT_FOUND, { status: 404, headers: NO_CACHE })
    if (text) {
      const textual = file.kind === 'text' || file.kind === 'markdown' || extensionOf(file.path) === 'svg'
      if (!textual) return Response.json({ ok: false, error: copyOf(effectsRoutesCopy).notText }, { headers: NO_CACHE })
      const head = readHead(blobs.file(file.hash), Math.min(file.size, TEXT_VIEW_BYTES_LIMIT))
      return Response.json(
        { ok: true, text: decodeText(head).text, truncated: file.size > TEXT_VIEW_BYTES_LIMIT },
        { headers: NO_CACHE },
      )
    }
    return fileResponse({
      file: blobs.file(file.hash),
      size: file.size,
      type: contentTypeOf(file.path, file.kind),
      etag: file.hash,
      range,
      ifNoneMatch,
    })
  }

  const sendBlob = (blob: { hash: string; size: number } | null, type: string, range?: string, ifNoneMatch?: string) =>
    blob
      ? fileResponse({ file: blobs.file(blob.hash), size: blob.size, type, etag: blob.hash, range, ifNoneMatch })
      : new Response(null, { status: 204, headers: NO_CACHE })

  app.get('/effects', (c) => c.json(library.list(), 200, NO_CACHE))

  app.get('/effects/:id', (c) => {
    const effect = library.get(c.req.param('id'))
    const body: EffectResult = effect ? { ok: true, effect } : { ok: false, error: NO_EFFECT() }
    return c.json(body, 200, NO_CACHE)
  })

  app.put('/effects/:id', async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    const version = versionOf(body?.version)
    if (!version)
      return c.json({ ok: false, error: copyOf(effectsRoutesCopy).needVersion } satisfies EffectResult, 200, NO_CACHE)
    const change = {
      ...(typeof body?.name === 'string' ? { name: body.name } : {}),
      ...(typeof body?.description === 'string' ? { description: body.description } : {}),
    }
    return c.json(detailResult(library.edit(c.req.param('id'), change, version)), 200, NO_CACHE)
  })

  app.delete('/effects/:id', (c) => {
    const version = versionOf(c.req.query('version'))
    if (!version)
      return c.json({ ok: false, error: copyOf(effectsRoutesCopy).needVersion } satisfies EffectResult, 200, NO_CACHE)
    return c.json(detailResult(library.remove(c.req.param('id'), version)), 200, NO_CACHE)
  })

  app.post('/effects/:id/restore', async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    const to = versionOf(body?.to)
    const version = versionOf(body?.version)
    if (!to || !version)
      return c.json({ ok: false, error: copyOf(effectsRoutesCopy).needToVersion } satisfies EffectResult, 200, NO_CACHE)
    return c.json(detailResult(library.restore(c.req.param('id'), to, version)), 200, NO_CACHE)
  })

  app.post('/effects/:id/revise', (c) => c.json(draftResult(library.startRevise(c.req.param('id'))), 200, NO_CACHE))

  app.get('/effects/:id/versions', (c) => {
    const id = c.req.param('id')
    const body: EffectVersionsResponse = { ok: library.has(id), versions: library.versions(id) }
    return c.json(body, 200, NO_CACHE)
  })

  app.get('/effects/:id/versions/:version', (c) => {
    const found = library.version(c.req.param('id'), versionOf(c.req.param('version')) ?? 0)
    const body: EffectVersionResult = found
      ? { ok: true, version: found.info, state: found.state }
      : { ok: false, error: copyOf(effectsRoutesCopy).noVersion }
    return c.json(body, 200, NO_CACHE)
  })

  app.get('/effects/:id/cover', (c) =>
    sendBlob(
      stateOf(c.req.param('id'), c.req.query())?.cover ?? null,
      'image/jpeg',
      undefined,
      c.req.header('if-none-match'),
    ),
  )

  app.get('/effects/:id/demo', (c) =>
    sendBlob(
      stateOf(c.req.param('id'), c.req.query())?.demo ?? null,
      'video/mp4',
      c.req.header('range'),
      c.req.header('if-none-match'),
    ),
  )

  for (const side of ['files', 'originals'] as const) {
    app.get(`/effects/:id/${side}/*`, (c) => {
      const id = c.req.param('id')
      const path = tailOf(c.req.url, `/effects/${encodeURIComponent(id)}/${side}/`)
      const state = stateOf(id, c.req.query())
      const file = path === null ? null : (state?.[side].find((item) => item.path === path) ?? null)
      return sendFile(file, c.req.query('text') !== undefined, c.req.header('range'), c.req.header('if-none-match'))
    })
  }

  app.get('/effects/:id/bench', (c) => {
    const id = c.req.param('id')
    const draft = c.req.query('draft') !== undefined
    const effect = library.get(id)
    const pending = library.draft(id)
    const dir = draft ? effects.draftBench(id) : effects.versionBench(id)
    const name = (draft ? pending?.state.name : effect?.state.name) ?? ''
    const body: EffectBench = dir
      ? { ok: true, id, name, draft, version: draft ? null : (effect?.version ?? null), dir }
      : { ok: false, error: draft ? NO_EFFECT_DRAFT() : NO_EFFECT() }
    return c.json(body, 200, NO_CACHE)
  })

  app.post('/effect-drafts', async (c) => {
    const body = (await c.req.json().catch(() => null)) as Partial<EffectCreateBody> | null
    const folder = typeof body?.folder === 'string' && body.folder.trim() ? body.folder.trim() : null
    let originals: Awaited<ReturnType<typeof readFolder>> = { ok: true, files: [], skipped: [] }
    if (folder) {
      originals = await readFolder(folder, blobs)
      if (!originals.ok) return c.json({ ok: false, error: originals.error } satisfies EffectDraftResult, 200, NO_CACHE)
    }
    const created = effects.createDraft({
      name: typeof body?.name === 'string' ? body.name : '',
      links: stringList(body?.links),
      pasted: typeof body?.pasted === 'string' ? body.pasted : '',
      origin: { kind: 'owner', project: null, thread: null },
      originals: originals.ok ? originals.files : [],
    })
    if (!created.ok && originals.ok) library.sweep(originals.files.map((file) => file.hash))
    return c.json({ ...draftResult(created), skipped: originals.ok ? originals.skipped : [] }, 200, NO_CACHE)
  })

  app.post('/effect-drafts/:id/originals', async (c) => {
    const id = c.req.param('id')
    const name = (c.req.query('name') ?? '').trim().replace(/^.*[\\/]/, '')
    if (!name)
      return c.json(
        { ok: false, error: copyOf(effectsRoutesCopy).needFileName } satisfies EffectDraftResult,
        200,
        NO_CACHE,
      )
    const temp = blobs.tempFile()
    try {
      await receiveFile(c.req.raw.body, temp, EFFECT_ORIGINALS_BYTES_LIMIT)
    } catch (error) {
      rmSync(temp, { force: true })
      const reason =
        error instanceof TooBig
          ? copyOf(effectsRoutesCopy).originalTooLarge(EFFECT_ORIGINALS_BYTES_LIMIT / 1_000_000)
          : (error as Error).message
      return c.json({ ok: false, error: reason } satisfies EffectDraftResult, 200, NO_CACHE)
    }
    if (extensionOf(name) === 'zip') {
      const read = await readPackage(temp, blobs)
      rmSync(temp, { force: true })
      if (!read.ok) return c.json({ ok: false, error: read.error } satisfies EffectDraftResult, 200, NO_CACHE)
      const top = name.replace(/\.zip$/i, '')
      const files = read.files.map((file) => ({ ...file, path: `${top}/${file.path}` }))
      return c.json({ ...draftResult(effects.addOriginals(id, files)), skipped: read.skipped }, 200, NO_CACHE)
    }
    const head = readHead(temp, 4096)
    const stored = await blobs.putFile(temp)
    const file = { path: name, hash: stored.hash, size: stored.size, kind: kindOf(name, head) }
    return c.json(draftResult(effects.addOriginals(id, [file])), 200, NO_CACHE)
  })

  app.get('/effect-drafts/:id', (c) => {
    const draft = library.draft(c.req.param('id'))
    const body: EffectDraftResult = draft ? { ok: true, draft } : { ok: false, error: NO_EFFECT_DRAFT() }
    return c.json(body, 200, NO_CACHE)
  })

  app.delete('/effect-drafts/:id', (c) => c.json({ ok: effects.discard(c.req.param('id')) }, 200, NO_CACHE))

  app.put('/effect-drafts/:id/thread', async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    const pick = (key: string) =>
      typeof body?.[key] === 'string' && (body[key] as string).trim() ? (body[key] as string).trim() : null
    const thread = { id: pick('threadId'), title: pick('title'), link: pick('link') }
    if (!thread.id || !thread.title || !thread.link)
      return c.json(
        { ok: false, error: copyOf(effectsRoutesCopy).needThread } satisfies EffectDraftResult,
        200,
        NO_CACHE,
      )
    const id = c.req.param('id')
    if (!effects.setThread(id, { id: thread.id, title: thread.title, link: thread.link }))
      return c.json({ ok: false, error: NO_EFFECT_DRAFT() } satisfies EffectDraftResult, 200, NO_CACHE)
    return c.json({ ok: true, draft: library.draft(id) } as EffectDraftResult, 200, NO_CACHE)
  })

  app.get('/effect-drafts/:id/thread', async (c) => {
    const draft = library.draft(c.req.param('id'))
    if (!draft) return c.json({ ok: false, error: NO_EFFECT_DRAFT() }, 200, NO_CACHE)
    const state = draft.thread && threads ? await threads.threadState(draft.thread.id) : null
    return c.json({ ok: true, state }, 200, NO_CACHE)
  })

  return app
}
