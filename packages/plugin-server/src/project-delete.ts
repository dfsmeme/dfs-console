import { createServer, type RequestListener } from 'node:http'
import path from 'node:path'
import { parseArgs } from 'node:util'
import {
  copyOf,
  envLanguage,
  PLUGIN_TOKEN_ENV,
  PROJECT_DELETE_HEADER,
  type ProjectDeleteReport,
  ProjectDeleteRequest,
  parsePluginBase,
  projectDeleteOnly,
  setAmbientLanguage,
} from '@dfs/contracts'
import { checkRequest, gateRequestOf, type PluginIdentity } from './auth.ts'
import { dataDirFrom } from './config.ts'
import { deleteOnlyCopy } from './copy/delete-only.ts'
import { isUnder, normalizeBase, stripBase } from './routing.ts'

export function startDeleteOnly(
  plugin: PluginIdentity,
  open: (
    dataDir: string,
    projectId: string,
    repoDir: string | null,
  ) => { handleApi: RequestListener; close?: () => void } | null,
) {
  setAmbientLanguage(envLanguage(process.env))
  const name = copyOf(plugin.name)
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
  const refuse = () => {
    console.error(copyOf(deleteOnlyCopy).onlyHosted(name))
    process.exit(2)
  }
  if (!token || base === null || !projectId || !Number.isInteger(port) || port <= 0 || port > 65535) return refuse()

  const opened = open(dataDirFrom(process.env, plugin.id), projectId, values.repo ? path.resolve(values.repo) : null)
  if (!opened) return refuse()
  const { handleApi, close } = opened

  const server = createServer((req, res) => {
    const decision = checkRequest(gateRequestOf(req), { plugin, mode: 'hosted', token })
    const inner = stripBase(req.url ?? '/', base)
    if (decision.kind !== 'allow' || inner === null || !isUnder(inner, 'api')) {
      res.writeHead(decision.kind === 'deny' ? decision.status : 404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end(decision.kind === 'deny' ? decision.message : copyOf(deleteOnlyCopy).onlyDelete)
      return
    }
    req.url = inner
    handleApi(req, res)
  })

  server.listen(port, host, () => console.log(copyOf(deleteOnlyCopy).started(name, projectId, port)))

  function shutdown() {
    server.close()
    close?.()
    process.exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

export function projectDeleteRoute(
  run: (request: ProjectDeleteRequest) => ProjectDeleteReport | Promise<ProjectDeleteReport>,
) {
  return async ({ req }: { req: { raw: Request } }) => {
    if (!req.raw.headers.get(PROJECT_DELETE_HEADER))
      return Response.json({ error: projectDeleteOnly() }, { status: 403 })
    const parsed = ProjectDeleteRequest.safeParse(await req.raw.json().catch(() => null))
    if (!parsed.success) return Response.json({ error: copyOf(deleteOnlyCopy).needAction }, { status: 400 })
    return Response.json(await run(parsed.data), { headers: { 'Cache-Control': 'no-store' } })
  }
}
