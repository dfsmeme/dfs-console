import { createHash, randomUUID } from 'node:crypto'
import {
  AGENT_LANGUAGE_HEADER,
  ASSET_ID_PATTERN,
  ambientLanguage,
  CODEX_THREAD_PREFIX,
  codexThreadKey,
  copyOf,
  decodeToolWrites,
  type HostThread,
  localized,
  PLUGIN_PROJECT_HEADER,
  PLUGIN_TOKEN_HEADER,
  parseCodexThread,
  pluginBase,
  STORYBOARD_MAIN_STYLE_PATH,
  subjectOf,
  TOOL_WRITES_HEADER,
  type ToolFileWrite,
  TURN_ID_HEADER,
  TURN_THREAD_HEADER,
} from '@dfs/contracts'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { CreateProjectResponse } from '../../shared/api.ts'
import type { PanelBinding } from '../../shared/codex-panel.ts'
import { projectLabel } from '../../shared/project-title.ts'
import { codexToolsText } from '../agent-text/codex-plugin/tools.ts'
import type { Checkpoints } from '../checkpoints/checkpoints.ts'
import type { Listing } from '../checkpoints/shadow-repo.ts'
import { applyUndo, planUndo } from '../checkpoints/undo.ts'
import type { ControlAction } from '../control-socket.ts'
import { codexPanelCopy } from '../copy/codex-panel.ts'
import type { Database } from '../db.ts'
import { randomToken } from '../hash.ts'
import { isGlobal, type PluginHost } from '../plugins/host.ts'
import type { HostThreads } from '../plugins/host-api.ts'
import type { PluginTurnSource } from '../plugins/turn-undo.ts'
import { projectEngineOf } from '../projects.ts'
import { fileHash, RemoteError } from '../remote/files.ts'
import { digestOf, type RemoteWrites } from '../remote/writes.ts'
import type { AgentSource } from '../threads/agent-instructions.ts'
import { ACCESS_SCOPES, ACCESS_VERSION, type AccessScope, CODEX_TOOLS, type CodexTool, covers } from './allowed.ts'
import { type BindHow, CodexBindings } from './bindings.ts'
import { codexGuide, GENERAL_TOPIC } from './guide.ts'
import { PluginLink } from './plugin-link.ts'

export const CODEX_ACCESS_ACTION = 'codex-access'
export const CODEX_CALL_ACTION = 'codex-call'
export const CODEX_CHANGES_ACTION = 'codex-changes'
export const CODEX_UNDO_ACTION = 'codex-undo'
export const CODEX_GUIDE_ACTION = 'codex-guide'

const PEER = 'codex'
const READ_TIMEOUT_MS = 5 * 60_000
const WRITE_TIMEOUT_MS = 10 * 60_000
const CHANGES_LIMIT = 30
const PROJECTS_LIMIT = 200
const EXACT_ASSET = new RegExp(`^${ASSET_ID_PATTERN}$`)
const say = () => copyOf(codexToolsText)

const Thread = z.string().regex(/^[A-Za-z0-9_-]{8,80}$/)
const Caller = z.object({
  thread: Thread.nullable(),
  turn: z.string().max(100).nullable().default(null),
  call: z.string().max(200).nullable().default(null),
  cwd: z.string().max(4096).nullable().default(null),
  forkedFrom: Thread.nullable().default(null).catch(null),
  own: z.boolean().default(true),
})
const Project = z.string().max(100)
const OwnStyles = z.object({ main: z.string().nullable(), brandIds: z.array(z.string()) })
const Scope = z.enum(ACCESS_SCOPES)
const AccessBody = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list'), caller: Caller }),
  z.object({
    action: z.literal('grant'),
    caller: Caller,
    project: Project,
    scope: Scope,
    library: z.boolean().default(false),
  }),
  z.object({ action: z.literal('revoke'), caller: Caller, project: Project }),
  z.object({
    action: z.literal('bind'),
    caller: Caller,
    project: Project.nullable(),
    origin: z.enum(['chosen', 'opened']).default('chosen'),
    carry: z.boolean().default(false),
  }),
  z.object({
    action: z.literal('create'),
    caller: Caller,
    slug: z.string().max(200),
    title: z.string().max(1000),
  }),
])
const CallBody = z.object({
  version: z.number(),
  caller: Caller,
  project: Project,
  tool: z.string().max(100),
  args: z.record(z.string(), z.unknown()).default({}),
  requestId: z.string().min(1).max(200).nullable().default(null),
})
const ChangesBody = z.object({ caller: Caller, project: Project })
const UndoBody = ChangesBody.extend({ change: z.string().max(100).nullable().default(null), confirmed: z.boolean() })

const GuideBody = z.object({
  caller: Caller,
  topic: z.string().min(1).max(100).default(GENERAL_TOPIC),
  project: Project.nullable().default(null),
})

export type { BindHow } from './bindings.ts'
export type CodexCaller = z.infer<typeof Caller>

export interface ProjectAccess {
  scope: AccessScope
  library: boolean
}

export interface CodexProject {
  id: string
  name: string
  access: ProjectAccess | null
}

export interface CodexListing {
  projects: CodexProject[]
  bound: PanelBinding
  own: boolean
  created?: string
}

export interface CodexChange {
  id: string
  tool: string
  subject: string | null
  files: string[]
  at: number
  undone: boolean
}

export type CodexUndo = { state: 'undone'; change: string; what: string } | { state: 'confirm'; items: string[] }

interface ChangeRow {
  id: string
  tool: string
  subject: string | null
  before_commit: string | null
  after_commit: string | null
  files: string
  created_at: number
  undone_at: number | null
}

export interface CodexToolsDeps {
  db: Database
  host: Pick<PluginHost, 'plugins' | 'ensureStarted' | 'acquire'>
  projects: {
    list: () => { id: string; name: string; title: string | null }[]
    resolve: (id: string) => { dir: string }
  }
  writes: Pick<RemoteWrites, 'once' | 'exclusive'>
  turns: PluginTurnSource
  checkpoints: Pick<Checkpoints, 'repo'>
  create: (project: { slug: string; title: string }) => Promise<CreateProjectResponse>
  sources: () => readonly AgentSource[]
  now?: () => number
}

class Refused extends RemoteError {
  readonly result: CallToolResult

  constructor(result: CallToolResult) {
    super('paused', '')
    this.result = result
  }
}

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  return value && typeof value === 'object' ? Object.values(value).flatMap(strings) : []
}

function textOf(result: CallToolResult) {
  const [first] = result.content
  return first?.type === 'text' ? first.text : ''
}

function changeRef(thread: string, change: string, side: 'before' | 'after') {
  return `refs/dfs/codex/${thread}/${change}/${side}`
}

export class CodexTools {
  readonly #deps: CodexToolsDeps
  readonly #link: PluginLink
  readonly #bindings: CodexBindings

  constructor(deps: CodexToolsDeps) {
    this.#deps = deps
    this.#link = new PluginLink({ host: deps.host, projects: () => deps.projects.list() })
    this.#bindings = new CodexBindings({ db: deps.db, projects: deps.projects, now: () => this.#now })
  }

  get #now() {
    return (this.#deps.now ?? Date.now)()
  }

  actions(): Record<string, ControlAction> {
    return {
      [CODEX_ACCESS_ACTION]: async (body) => {
        const input = AccessBody.parse(body)
        if (input.action === 'grant')
          this.grant(input.caller, input.project, { scope: input.scope, library: input.library })
        if (input.action === 'revoke') this.revoke(input.caller, input.project)
        if (input.action === 'bind') this.bind(input.caller, input.project, input)
        if (input.action !== 'create') return this.listing(input.caller)
        const created = await this.create(input.caller, { slug: input.slug, title: input.title })
        return { ...this.listing(input.caller), created }
      },
      [CODEX_CALL_ACTION]: (body, signal) => {
        const input = CallBody.parse(body)
        if (input.version !== ACCESS_VERSION) throw new Error(say().badVersion)
        return this.call(input.caller, input.project, input.tool, input.args, input.requestId, signal)
      },
      [CODEX_CHANGES_ACTION]: (body) => {
        const { caller, project } = ChangesBody.parse(body)
        return { changes: this.changes(caller, project) }
      },
      [CODEX_UNDO_ACTION]: (body) => {
        const { caller, project, change, confirmed } = UndoBody.parse(body)
        return this.undo(caller, project, change, confirmed)
      },
      [CODEX_GUIDE_ACTION]: (body) => {
        const { caller, topic, project } = GuideBody.parse(body)
        return { text: this.guide(caller, topic, project) }
      },
    }
  }

  listing(caller: CodexCaller): CodexListing {
    return { projects: this.projects(caller), bound: this.#bindings.current(caller), own: this.#own(caller) }
  }

  bind(caller: CodexCaller, projectId: string | null, how?: BindHow) {
    if (projectId !== null) this.#project(projectId)
    this.#bindings.bind(this.#conversation(caller), projectId, how)
  }

  async create(caller: CodexCaller, project: { slug: string; title: string }) {
    const made = await this.#deps.create(project)
    if (!made.ok) throw new Error([made.error, made.cleanup].filter(Boolean).join('\n'))
    if (this.#own(caller)) this.bind(caller, made.id)
    return made.id
  }

  projects(caller: CodexCaller): CodexProject[] {
    return this.#deps.projects
      .list()
      .slice(0, PROJECTS_LIMIT)
      .map((project) => ({
        id: project.id,
        name: projectLabel(project),
        access: caller.thread ? this.#access(caller.thread, project.id) : null,
      }))
  }

  grant(caller: CodexCaller, projectId: string, access: ProjectAccess) {
    const thread = this.#conversation(caller)
    this.#project(projectId)
    this.#deps.db
      .prepare(
        'INSERT OR REPLACE INTO codex_access (thread, project_id, scope, library, version, granted_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(thread, projectId, access.scope, access.library ? 1 : 0, ACCESS_VERSION, this.#now)
    const { project } = this.#bindings.current(caller)
    if (project !== projectId && (project === null || access.scope !== 'read')) this.bind(caller, projectId)
  }

  revoke(caller: CodexCaller, projectId: string) {
    this.#deps.db
      .prepare('DELETE FROM codex_access WHERE thread = ? AND project_id = ?')
      .run(this.#thread(caller), projectId)
  }

  guide(caller: CodexCaller, topic: string, projectId: string | null) {
    if (projectId === null) return codexGuide(this.#deps.sources(), topic, null)
    this.#allowed(caller, projectId, 'read')
    const { dir } = this.#project(projectId)
    return codexGuide(this.#deps.sources(), topic, { dir, engine: projectEngineOf(dir) })
  }

  threads(threads: HostThreads): HostThreads {
    return {
      ...threads,
      get: (id) => (id.startsWith(CODEX_THREAD_PREFIX) ? this.#hostThread(id) : threads.get(id)),
    }
  }

  #hostThread(id: string): HostThread | null {
    const found = parseCodexThread(id)
    if (!found || !this.#access(found.thread, found.projectId)) return null
    return { id, projectId: found.projectId, title: 'Codex', parentId: null, state: 'idle', worktree: null }
  }

  changes(caller: CodexCaller, projectId: string): CodexChange[] {
    const { thread } = this.#allowed(caller, projectId, 'read')
    const rows = this.#deps.db
      .prepare(
        'SELECT * FROM codex_changes WHERE project_id = ? AND thread = ? ORDER BY created_at DESC, rowid DESC LIMIT ?',
      )
      .all(projectId, thread, CHANGES_LIMIT) as unknown as ChangeRow[]
    return rows.map((row) => ({
      id: row.id,
      tool: row.tool,
      subject: row.subject,
      files: JSON.parse(row.files) as string[],
      at: row.created_at,
      undone: row.undone_at !== null,
    }))
  }

  async call(
    caller: CodexCaller,
    projectId: string,
    name: string,
    args: Record<string, unknown>,
    requestId: string | null = null,
    signal?: AbortSignal,
  ): Promise<CallToolResult> {
    const tool = Object.hasOwn(CODEX_TOOLS, name) ? CODEX_TOOLS[name] : undefined
    if (!tool) throw new Error(say().unknownTool(name))
    const { thread } = this.#allowed(caller, projectId, tool.scope)
    const allowed = () => {
      const { access } = this.#allowed(caller, projectId, tool.scope)
      if (tool.library && !access.library) throw new Error(say().needLibrary)
      return access
    }
    allowed()
    const input = await this.#input(thread, projectId, tool, name, args, allowed)
    if (!tool.writes) {
      const { result } = await this.#plugin(projectId, tool, input, { thread, recheck: allowed, signal })
      return this.#shown(result, projectId, name, allowed().library)
    }
    const digest = digestOf([projectId, name, input])
    const key = requestId ? ['request', requestId] : ['call', caller.call ?? randomUUID()]
    const opId = createHash('sha256')
      .update(JSON.stringify([thread, ...key, digest]))
      .digest('hex')
    try {
      return (await this.#deps.writes.once(
        PEER,
        opId,
        digest,
        () => this.#write(caller, thread, projectId, name, tool, input, allowed, signal),
        { kind: 'plugin', plugin: tool.plugin, tool: tool.tool },
        codexThreadKey(projectId, thread),
      )) as CallToolResult
    } catch (error) {
      if (error instanceof Refused) return error.result
      throw error
    }
  }

  async undo(caller: CodexCaller, projectId: string, change: string | null, confirmed: boolean): Promise<CodexUndo> {
    const { thread } = this.#allowed(caller, projectId, 'edit')
    const recheck = () => void this.#allowed(caller, projectId, 'edit')
    return this.#deps.writes.exclusive(
      projectId,
      'Codex',
      async () => {
        const row = this.#change(thread, projectId, change)
        const key = codexThreadKey(projectId, thread)
        const kind = CODEX_TOOLS[row.tool]?.undo ?? null
        const { plugin = '' } = CODEX_TOOLS[row.tool] ?? {}
        if (kind === 'records') {
          const [answer] = (await this.#deps.turns.check(projectId, key, row.id, [plugin])).filter(
            (candidate) => candidate.plugin === plugin,
          )
          if (!answer?.report) throw new Error(say().undoBlocked(answer?.error ?? plugin))
          if (answer.report.blocked) throw new Error(say().undoBlocked(answer.report.blocked))
          if (!answer.report.changed) throw new Error(say().cannotUndo)
          if (answer.report.conflicts.length && !confirmed)
            return { state: 'confirm' as const, items: answer.report.conflicts }
          const [applied] = await this.#deps.turns.apply(projectId, key, row.id, [plugin], recheck)
          if (!applied?.report?.ok) throw new Error(say().undoBlocked(applied?.report?.error ?? applied?.error ?? ''))
        } else await this.#undoFiles(projectId, row)
        this.#deps.db.prepare('UPDATE codex_changes SET undone_at = ? WHERE id = ?').run(this.#now, row.id)
        return { state: 'undone' as const, change: row.id, what: row.subject ?? row.tool }
      },
      undefined,
      recheck,
    )
  }

  async #undoFiles(projectId: string, row: ChangeRow) {
    const paths = JSON.parse(row.files) as string[]
    if (!row.before_commit || !row.after_commit || !paths.length) throw new Error(say().cannotUndo)
    const { dir } = this.#project(projectId)
    const repo = this.#deps.checkpoints.repo(projectId, dir)
    const before = row.before_commit
    const after = row.after_commit
    await repo.exclusive(async () => {
      const segments = [{ start: before, end: after, kind: 'agent' as const, paths }]
      const plan = await planUndo(repo, { before, after, segments }, await repo.snapshot())
      if (plan.conflicts.length)
        throw new Error(say().undoConflict([...new Set(plan.conflicts.map(({ path }) => path))].join(', ')))
      await applyUndo(repo, dir, before, plan.actions)
    })
  }

  #change(thread: string, projectId: string, id: string | null) {
    const { db } = this.#deps
    const row = (
      id
        ? db
            .prepare('SELECT * FROM codex_changes WHERE id = ? AND project_id = ? AND thread = ?')
            .get(id, projectId, thread)
        : db
            .prepare(
              'SELECT * FROM codex_changes WHERE project_id = ? AND thread = ? AND undone_at IS NULL ORDER BY created_at DESC, rowid DESC LIMIT 1',
            )
            .get(projectId, thread)
    ) as ChangeRow | undefined
    if (!row) throw new Error(id ? say().noChange(id) : say().nothingToUndo)
    if (row.undone_at !== null) throw new Error(say().alreadyUndone)
    return row
  }

  #own({ thread, own }: CodexCaller) {
    return thread !== null && (own || this.#bindings.knows(thread))
  }

  #conversation(caller: CodexCaller) {
    const thread = this.#thread(caller)
    if (!this.#own(caller)) throw new Error(copyOf(codexPanelCopy).draft)
    return thread
  }

  #thread(caller: CodexCaller) {
    if (!caller.thread) throw new Error(say().noThread)
    return caller.thread
  }

  #project(projectId: string) {
    const found = this.#deps.projects.list().find(({ id }) => id === projectId)
    if (!found) throw new Error(say().noProject(projectId))
    return { name: projectLabel(found), dir: this.#deps.projects.resolve(projectId).dir }
  }

  #access(thread: string, projectId: string): ProjectAccess | null {
    const row = this.#deps.db
      .prepare('SELECT scope, library FROM codex_access WHERE thread = ? AND project_id = ? AND version = ?')
      .get(thread, projectId, ACCESS_VERSION) as { scope: AccessScope; library: number } | undefined
    return row ? { scope: row.scope, library: row.library === 1 } : null
  }

  #allowed(caller: CodexCaller, projectId: string, scope: AccessScope) {
    const thread = this.#thread(caller)
    const { name } = this.#project(projectId)
    const access = this.#access(thread, projectId)
    if (!access) throw new Error(say().noAccess(name))
    if (!covers(access.scope, scope)) throw new Error(say().needScope(name, scope))
    if (scope !== 'read') {
      const { project } = this.#bindings.current(caller)
      if (project !== projectId) throw new Error(say().otherProject(name, project && this.#project(project).name))
    }
    return { thread, access }
  }

  async #input(
    thread: string,
    projectId: string,
    tool: CodexTool,
    name: string,
    args: Record<string, unknown>,
    allowed: () => ProjectAccess,
  ) {
    const { scope, machine: _machine, project: _project, ...rest } = args
    if (name === 'find_assets') {
      if (scope !== undefined && scope !== 'project' && scope !== 'library') throw new Error(say().badArguments)
      if (scope === 'library' && !allowed().library) throw new Error(say().needLibrary)
      return { ...rest, machine: 'this', ...(scope === 'library' ? {} : { project: 'current' }) }
    }
    const named = [rest.id, rest.asset_id, ...(Array.isArray(rest.asset_ids) ? rest.asset_ids : [])]
    if (tool.plugin === 'assets' && named.some((id) => id !== undefined && !EXACT_ASSET.test(String(id).trim())))
      throw new Error(say().remoteAsset)
    if (name === 'get_topic') return { purpose: 'make' }
    if (allowed().library) return rest
    if (name === 'get_usage' && !(await this.#ownStyle(projectId, rest.id))) throw new Error(say().needLibrary)
    const ids = new Set(strings(rest).flatMap((text) => text.match(new RegExp(ASSET_ID_PATTERN, 'g')) ?? []))
    for (const id of ids) if (!(await this.#inProject(thread, projectId, id))) throw new Error(say().otherAsset(id))
    return rest
  }

  async #ownStyle(projectId: string, id: unknown) {
    const { main, brandIds } = await this.#link.json(OwnStyles, projectId, 'storyboard', STORYBOARD_MAIN_STYLE_PATH)
    return id === main || brandIds.some((brand) => brand === id)
  }

  async #inProject(thread: string, projectId: string, id: string) {
    const { result } = await this.#plugin(projectId, CODEX_TOOLS.get_asset as CodexTool, { id }, { thread })
    if (result.isError) return false
    const asset = JSON.parse(textOf(result)) as AssetView
    return (
      asset.project?.id === projectId ||
      Boolean(asset.alsoBroughtInBy?.some((project) => project.id === projectId)) ||
      [...(asset.usedBy ?? []), ...(asset.usedIn ?? [])].some((use) => use.projectId === projectId)
    )
  }

  #shown(result: CallToolResult, projectId: string, name: string, library: boolean): CallToolResult {
    const { content, isError } = result
    if (name !== 'get_asset' || isError) return { content, ...(isError ? { isError } : {}) }
    const {
      importedFrom: _from,
      contentHash: _hash,
      usesNotChecked,
      ...asset
    } = JSON.parse(textOf(result)) as AssetView
    const here = <T extends { projectId?: string }>(uses: T[] | undefined) =>
      uses?.filter((use) => library || use.projectId === projectId)
    const shown = {
      ...asset,
      project: library || asset.project?.id === projectId ? asset.project : undefined,
      alsoBroughtInBy: library ? asset.alsoBroughtInBy : undefined,
      usedBy: here(asset.usedBy),
      usedIn: here(asset.usedIn),
      renderedAs: here(asset.renderedAs),
      ...(library ? { usesNotChecked } : {}),
    }
    return { content: [{ type: 'text', text: JSON.stringify(shown, null, 2) }] }
  }

  #write(
    caller: CodexCaller,
    thread: string,
    projectId: string,
    name: string,
    tool: CodexTool,
    input: Record<string, unknown>,
    recheck: () => void,
    signal?: AbortSignal,
  ) {
    return this.#deps.writes
      .exclusive(
        projectId,
        'Codex',
        async () => {
          const change = `chg_${randomUUID().replaceAll('-', '').slice(0, 20)}`
          const run = () => this.#plugin(projectId, tool, input, { thread, change, recheck })
          const { result, files, snapshot, problem } =
            tool.undo === 'files'
              ? await this.#recorded(projectId, thread, change, run)
              : { ...(await run()), ...PLAIN }
          if (result.isError) throw new Refused({ content: result.content, isError: true })
          const undoable = tool.undo === 'records' || (snapshot !== null && files.length > 0)
          if (undoable)
            this.#deps.db
              .prepare(
                'INSERT INTO codex_changes (id, thread, project_id, turn, tool, subject, before_commit, after_commit, files, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
              )
              .run(
                change,
                thread,
                projectId,
                caller.turn,
                name,
                subjectOf(result._meta),
                snapshot?.before ?? null,
                snapshot?.after ?? null,
                JSON.stringify(files),
                this.#now,
              )
          const note = undoable
            ? files.length
              ? say().changedFiles(change, files.join(', '))
              : say().changed(change)
            : problem
              ? say().noSnapshot(problem)
              : tool.scope === 'edit' && tool.undo === null
                ? say().noUndo
                : null
          return { content: [...result.content, ...(note ? [{ type: 'text' as const, text: note }] : [])] }
        },
        signal,
        recheck,
      )
      .catch((error: unknown) => {
        if (error instanceof RemoteError && !(error instanceof Refused) && error.code === 'busy')
          throw new RemoteError('paused', error.message)
        throw error
      })
  }

  async #recorded(
    projectId: string,
    thread: string,
    change: string,
    run: () => Promise<{ result: CallToolResult; writes: readonly ToolFileWrite[] }>,
  ) {
    const repo = this.#deps.checkpoints.repo(projectId, this.#project(projectId).dir)
    const keep = (side: 'before' | 'after', parent: string | null) =>
      repo.exclusive(async () => {
        const commit = await repo.commit(await repo.snapshot(), parent, `dfs ${side} ${change}`)
        await repo.updateRef(changeRef(thread, change, side), commit)
        return commit
      })
    let problem: string | null = null
    const failed = (error: Error) => {
      problem = error.message
      return null
    }
    const before = await keep('before', null).catch(failed)
    const { result, writes } = await run()
    const after = before && !result.isError ? await keep('after', before).catch(failed) : null
    if (!before || !after) return { result, files: [], snapshot: null, problem }
    const { changed, exact } = await repo.exclusive(async () => {
      const [from, to] = [await repo.listing(before), await repo.listing(after)]
      const hashOf = async (listing: Listing, path: string) => {
        const entry = listing.get(path)
        return entry ? fileHash(await repo.readBlob(entry.oid)) : null
      }
      const changed = new Set(await repo.changedPaths(before, after))
      const written = writes.filter(({ path }) => changed.has(path))
      for (const write of written)
        if ((await hashOf(from, write.path)) !== write.before || (await hashOf(to, write.path)) !== write.after)
          return { changed, exact: null }
      return { changed, exact: written.map(({ path }) => path) }
    })
    if (!exact || (changed.size && !exact.length)) problem = say().changedMeanwhile
    return { result, files: exact ?? [], snapshot: problem ? null : { before, after }, problem }
  }

  async #plugin(
    projectId: string,
    tool: CodexTool,
    args: Record<string, unknown>,
    options: { thread: string; change?: string; recheck?: () => void; signal?: AbortSignal | undefined },
  ) {
    const plugin = this.#deps.host.plugins.find(({ manifest }) => manifest.id === tool.plugin)
    if (!plugin?.manifest.mcp) throw new Error(say().unknownTool(tool.tool))
    const instance = isGlobal(plugin) ? null : projectId
    const status = await this.#deps.host.ensureStarted(instance, tool.plugin)
    options.recheck?.()
    const target = status?.state === 'running' ? this.#deps.host.acquire(instance, tool.plugin) : undefined
    if (!target) throw new RemoteError('paused', say().notRunning(localized(plugin.manifest.name)))
    const receipt = options.change ? randomToken(16) : null
    const timeout = AbortSignal.timeout(options.change ? WRITE_TIMEOUT_MS : READ_TIMEOUT_MS)
    const response = await fetch(
      `http://127.0.0.1:${target.port}${pluginBase(instance, tool.plugin)}${plugin.manifest.mcp}`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          [PLUGIN_TOKEN_HEADER]: target.token,
          [PLUGIN_PROJECT_HEADER]: projectId,
          [AGENT_LANGUAGE_HEADER]: ambientLanguage(),
          [TURN_THREAD_HEADER]: codexThreadKey(projectId, options.thread),
          ...(options.change ? { [TURN_ID_HEADER]: options.change } : {}),
          ...(receipt ? { [TOOL_WRITES_HEADER]: receipt } : {}),
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: tool.tool, arguments: args },
        }),
        signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
      },
    )
    const body = (await response.json().catch(() => null)) as {
      result?: CallToolResult
      error?: { message?: string }
    } | null
    if (!body?.result) throw new Error(say().toolFailed(body?.error?.message ?? `HTTP ${response.status}`))
    const writes = (receipt && decodeToolWrites(receipt, response.headers.get(TOOL_WRITES_HEADER))) || []
    return { result: body.result, writes }
  }
}

const PLAIN = { files: [] as string[], snapshot: null, problem: null }

interface AssetUse {
  projectId?: string
}

interface AssetView {
  project?: { id: string } | null | undefined
  alsoBroughtInBy?: { id: string }[] | undefined
  usedBy?: AssetUse[] | undefined
  usedIn?: AssetUse[] | undefined
  renderedAs?: AssetUse[] | undefined
  importedFrom?: unknown
  contentHash?: unknown
  usesNotChecked?: unknown
}
