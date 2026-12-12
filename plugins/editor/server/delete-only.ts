import { createServer, type ServerResponse } from 'node:http'
import path from 'node:path'
import { parseArgs } from 'node:util'
import {
  copyOf,
  PLUGIN_TOKEN_ENV,
  PROJECT_DELETE_HEADER,
  ProjectDeleteRequest,
  parsePluginBase,
  projectDeleteOnly,
} from '@dfs/contracts'
import { checkRequest, gateRequestOf } from '@dfs/plugin-server/auth'
import { normalizeBase, splitUrl, stripBase } from '@dfs/plugin-server/routing'
import { deleteOnlyCopy } from './copy/delete-only.ts'
import { PLUGIN } from './plugin.ts'
import { cacheDirFor, dataDirFor } from './project.ts'
import { type EditorDeleteSource, editorProjectDelete, recordedEngineDirs } from './project-delete.ts'

const host = '127.0.0.1'
const { values } = parseArgs({
  options: { repo: { type: 'string' }, port: { type: 'string' }, base: { type: 'string' } },
  strict: true,
})
const port = Number(values.port)
const base = normalizeBase(values.base)
const token = process.env[PLUGIN_TOKEN_ENV]
delete process.env[PLUGIN_TOKEN_ENV]
const projectId = base === null ? null : (parsePluginBase(base)?.projectId ?? null)
if (!values.repo || !token || base === null || !projectId || !Number.isInteger(port) || port <= 0 || port > 65535) {
  console.error((): string => copyOf(deleteOnlyCopy).onlyHosted)
  process.exit(2)
}

const repoDir = path.resolve(values.repo)
const source: EditorDeleteSource = {
  repoDir,
  projectId: async () => projectId,
  engineDirs: () => recordedEngineDirs(dataDirFor(repoDir)),
  dataDirFor: (key) => dataDirFor(key),
  cacheDirFor: (key) => cacheDirFor(key),
  rendering: () => null,
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

async function readJson(req: AsyncIterable<Buffer>) {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk)
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
  } catch {
    return null
  }
}

const server = createServer(async (req, res) => {
  const decision = checkRequest(gateRequestOf(req), { plugin: PLUGIN, mode: 'hosted', token })
  if (decision.kind === 'deny') return sendJson(res, decision.status, { error: decision.message })
  const inner = stripBase(req.url ?? '/', base)
  const pathname = inner === null ? null : splitUrl(inner).pathname
  if (pathname === '/api/health') return sendJson(res, 200, { ok: true, name: 'editor' })
  if (pathname !== '/api/project-delete') return sendJson(res, 404, { error: copyOf(deleteOnlyCopy).onlyDelete })
  if (req.method !== 'POST') return sendJson(res, 405, { error: copyOf(deleteOnlyCopy).usePost })
  if (!req.headers[PROJECT_DELETE_HEADER]) return sendJson(res, 403, { error: projectDeleteOnly })
  const request = ProjectDeleteRequest.safeParse(await readJson(req))
  if (!request.success) return sendJson(res, 400, { error: copyOf(deleteOnlyCopy).needAction })
  return sendJson(res, 200, await editorProjectDelete(source, request.data))
})

server.listen(port, host, () => console.log(copyOf(deleteOnlyCopy).started(projectId, port)))

function shutdown() {
  server.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
