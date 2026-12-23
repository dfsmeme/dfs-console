import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { rm, rmdir } from 'node:fs/promises'
import path from 'node:path'
import {
  copyOf,
  PLUGIN_PROJECT_HEADER,
  ProjectId,
  TopicMaterial,
  TURN_THREAD_HEADER,
  withSubject,
} from '@dfs/contracts'
import { agentCopy, requestAgentLanguage, withAgentLanguage } from '@dfs/plugin-server/agent-language'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import {
  CallToolRequestSchema,
  type CallToolResult,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { MATERIAL_TEXT_LIMIT, NOTE_LIMIT, OUTLINES_PER_BATCH, TITLE_LIMIT, TOPIC_KINDS } from '../shared/api.ts'
import { mcpText } from './agent-text/mcp.ts'
import { assetKinds, httpUrl } from './app.ts'
import type { Bench, BenchTarget, Seen } from './bench.ts'
import { appCopy } from './copy/app.ts'
import { hostCopy } from './copy/host.ts'
import { toolTitlesCopy } from './copy/tool-titles.ts'
import { topicsCopy } from './copy/topics.ts'
import { FILES_LIMIT } from './desktop-screen.ts'
import type { Host } from './host.ts'
import type { Leads } from './leads.ts'
import { type Notes, NotesError } from './notes.ts'
import { ACTIONS, BenchError } from './screen.ts'
import { RefusedError, type Topics } from './topics.ts'

const say = () => agentCopy(mcpText)

export const TOOL = {
  leads: 'list_leads',
  topic: 'get_topic',
  submit: 'submit_outlines',
  revise: 'revise_outline',
  material: 'save_material',
  supplement: 'handle_supplement',
  fix: 'correct_material',
  search: 'search_notes',
  read: 'read_note',
  open: 'open_test',
  act: 'act_in_test',
  finish: 'finish_test',
  cancel: 'cancel_test',
} as const

const LEADS_LISTED = 20
const RECORDINGS_DIR = 'research'
export const PURPOSES = ['make', 'outlines', 'research'] as const
const SAVED_KINDS = ['text', 'link', 'note', 'image', 'video', 'recording'] as const

export interface McpDeps {
  leads: Leads
  topics: Topics
  notes: Notes
  bench: Bench
  host: Pick<Host, 'project' | 'projects' | 'saveRecording' | 'library'>
}

type Key = keyof typeof TOOL
interface Definition<T extends z.ZodType> {
  schema: T
  hints: { read?: boolean; web?: boolean }
  run: (
    deps: McpDeps,
    projectId: string,
    input: z.infer<T>,
    threadId: string | null,
  ) => Promise<CallToolResult> | CallToolResult
}

const define = <T extends z.ZodType>(definition: Definition<T>) => definition as unknown as Definition<z.ZodType>

function textResult(text: string): CallToolResult {
  return { content: [{ type: 'text', text }] }
}

function errorResult(text: string): CallToolResult {
  return { content: [{ type: 'text', text }], isError: true }
}

function seenResult(seen: Seen): CallToolResult {
  const copy = say()
  return {
    content: [
      {
        type: 'text',
        text: [
          copy.untrusted,
          seen.url ? copy.seen(seen.id, seen.title, seen.url) : copy.seenApp(seen.id, seen.title),
          seen.text,
        ].join('\n'),
      },
      { type: 'image', data: seen.shot.data, mimeType: seen.shot.mimeType },
    ],
  }
}

export function fileName(name: string, id: string) {
  const clean = name
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
  return `${copyOf(hostCopy).recording}-${Array.from(clean).slice(0, 40).join('') || 'test'}-${id.slice(-6).replace(/[^A-Za-z0-9]/g, 'x')}.mp4`
}

async function sha256Of(file: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

function definitions(): Record<Key, Definition<z.ZodType>> {
  const copy = say()
  const revision = z.number().int().positive()
  const outline = z.strictObject({
    title: z.string().min(1).max(TITLE_LIMIT).describe(copy.outlineTitle),
    hook: z.string().min(1).max(3000).describe(copy.hook),
    sections: z
      .array(
        z.strictObject({
          point: z.string().min(1).max(3000).describe(copy.point),
          evidence: z.string().min(1).max(3000).describe(copy.evidence),
        }),
      )
      .min(2)
      .max(12)
      .describe(copy.sections),
    ending: z.string().min(1).max(3000).describe(copy.ending),
  })
  const content = {
    text: z.string().max(MATERIAL_TEXT_LIMIT).optional().describe(copy.text),
    url: z.string().max(4096).optional().describe(copy.url),
    source: z.string().max(NOTE_LIMIT).optional().describe(copy.source),
    scope: z.string().max(NOTE_LIMIT).optional().describe(copy.scope),
    assetId: z.string().optional().describe(copy.asset),
    note: z.string().max(NOTE_LIMIT).optional().describe(copy.note),
  }
  const test = z.string().describe(copy.testId)
  return {
    leads: define({
      schema: z.strictObject({}),
      hints: { read: true },
      run: ({ leads }) =>
        textResult(
          JSON.stringify(
            leads
              .list()
              .filter((lead) => lead.state === 'new' && lead.verdict === 'recommended')
              .slice(0, LEADS_LISTED)
              .map(({ title, summary, url, reason, angle, sources }) => ({
                title,
                summary,
                url,
                reason,
                angle,
                sources: sources.map((source) => source.name),
              })),
            null,
            2,
          ),
        ),
    }),
    topic: define({
      schema: z.strictObject({ purpose: z.enum(PURPOSES).optional().describe(copy.purpose) }),
      hints: { read: true },
      run: ({ topics, notes }, projectId, input, threadId) => {
        const topic = topics.view(projectId)
        if (!topic) return errorResult(copy.noTopic)
        const handed = threadId ? topics.jobs(projectId).find((job) => job.threadId === threadId)?.kind : undefined
        const purpose = input.purpose ?? handed ?? 'make'
        const json = (value: unknown) => textResult(JSON.stringify(value, null, 2))
        if (purpose === 'make') {
          const brief = topics.brief(projectId)
          return brief ? json(brief) : textResult(copy.notSelected)
        }
        const { title, brief, kind, lead, revision: at, selected, outlines, materials } = topic
        const versions = outlines.map(({ at: _at, outline: { id: _id, ...doc }, ...version }) => ({
          ...version,
          ...doc,
        }))
        if (purpose === 'outlines')
          return json({ title, brief, kind, lead, revision: at, selected, outlines: versions })
        return json({
          title,
          brief,
          kind,
          lead,
          revision: at,
          selected,
          outline: versions.find((version) => version.id === selected) ?? null,
          materials: materials.map(({ updatedAt: _at, test: record, ...material }) => ({
            ...material,
            ...(record ? { test: record } : {}),
          })),
          notes: notes.allowed ? copy.folderAllowed : copy.folderDenied,
        })
      },
    }),
    submit: define({
      schema: z.strictObject({
        revision: revision.describe(copy.revision),
        kind: z.enum(TOPIC_KINDS).describe(copy.kind),
        outlines: z.array(outline).length(OUTLINES_PER_BATCH).describe(copy.outlines),
      }),
      hints: {},
      run: ({ topics }, projectId, input) =>
        textResult(
          copy.submitted(topics.submitOutlines(projectId, input.revision, input.outlines, input.kind).join(', ')),
        ),
    }),
    revise: define({
      schema: z.strictObject({
        revision: revision.describe(copy.revision),
        base: z.string().describe(copy.outlineId),
        outline,
      }),
      hints: {},
      run: ({ topics }, projectId, input) =>
        textResult(
          copy.revised(topics.reviseOutline(projectId, input.revision, input.base, input.outline, 'assistant')),
        ),
    }),
    material: define({
      schema: z.strictObject({
        outline: z.string().describe(copy.outlineId),
        kind: z.enum(SAVED_KINDS).describe(copy.materialKind),
        ...content,
        text: z.string().min(1).max(MATERIAL_TEXT_LIMIT).describe(copy.text),
      }),
      hints: {},
      run: async ({ topics, host }, projectId, input) => {
        topics.requireSelected(projectId, input.outline)
        const url = input.url ? httpUrl(input.url) : null
        if (input.url && !url) return errorResult(copyOf(appCopy).badUrl)
        await checkAsset(host, input.kind, input.assetId)
        const [id] = topics.addMaterials(projectId, input.outline, [
          {
            origin: 'research',
            state: 'used',
            kind: input.kind,
            text: input.text,
            url,
            source: input.source,
            scope: input.scope,
            assetId: input.assetId,
            note: input.note,
            by: 'assistant',
          },
        ])
        return withSubject<CallToolResult>(textResult(copy.saved(id ?? '')), input.source ?? input.text.slice(0, 40))
      },
    }),
    supplement: define({
      schema: z.strictObject({
        id: z.string().describe(copy.id),
        revision: revision.describe(copy.materialRevision),
        used: z.boolean().describe(copy.used),
        text: content.text,
        scope: content.scope,
        note: z.string().min(1).max(NOTE_LIMIT).describe(copy.note),
      }),
      hints: {},
      run: ({ topics }, projectId, input) => {
        const material = topics.material(projectId, input.id)
        if (material?.origin !== 'supplement') return errorResult(copyOf(topicsCopy).materialMissing)
        topics.changeMaterial(
          projectId,
          input.id,
          input.revision,
          {
            state: input.used ? 'used' : 'dropped',
            text: input.used ? (input.text ?? '') : '',
            scope: input.scope ?? null,
            note: input.note,
          },
          'assistant',
        )
        return textResult(copy.saved(input.id))
      },
    }),
    fix: define({
      schema: z.strictObject({
        id: z.string().describe(copy.id),
        revision: revision.describe(copy.materialRevision),
        text: content.text,
        scope: content.scope,
        note: content.note,
      }),
      hints: {},
      run: ({ topics }, projectId, { id, revision: expected, ...change }) => {
        const given = Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined))
        topics.changeMaterial(projectId, id, expected, given, 'assistant')
        return textResult(copy.saved(id))
      },
    }),
    search: define({
      schema: z.strictObject({ query: z.string().min(1).max(200).describe(copy.query) }),
      hints: { read: true },
      run: async ({ topics, notes }, projectId, { query }) => {
        topics.requireSelected(projectId)
        const hits = await notes.search(query)
        return textResult(hits.length ? `${copy.untrusted}\n${JSON.stringify(hits, null, 2)}` : copy.noHits)
      },
    }),
    read: define({
      schema: z.strictObject({
        note: z.string().min(1).max(4096).describe(copy.notePath),
        page: z.number().int().min(1).default(1).describe(copy.page),
      }),
      hints: { read: true },
      run: async ({ topics, notes }, projectId, { note, page }) => {
        topics.requireSelected(projectId)
        const read = await notes.read(note, page)
        return withSubject<CallToolResult>(
          textResult([copy.untrusted, copy.pageOf(read.page, read.pages), read.text].join('\n')),
          note,
        )
      },
    }),
    open: define({
      schema: z.strictObject({
        outline: z.string().describe(copy.outlineId),
        goal: z.string().min(1).max(NOTE_LIMIT).describe(copy.goal),
        url: z.string().max(4096).optional().describe(copy.testUrl),
        app: z.string().min(1).max(200).optional().describe(copy.app),
        files: z.array(z.string().min(1).max(4096)).max(FILES_LIMIT).optional().describe(copy.files),
      }),
      hints: { web: true },
      run: async ({ topics, bench, host }, projectId, input) => {
        topics.requireSelected(projectId, input.outline)
        if ((input.url === undefined) === (input.app === undefined)) return errorResult(copy.oneTarget)
        const projectDir = input.app === undefined ? null : (await host.project(projectId))?.dir
        if (projectDir === undefined) return errorResult(copyOf(hostCopy).noFolder)
        const target: BenchTarget =
          input.app !== undefined && projectDir !== null
            ? { app: input.app, files: input.files ?? [], projectDir }
            : { url: input.url ?? '' }
        return withSubject<CallToolResult>(
          seenResult(await bench.open(projectId, input.outline, input.goal, target)),
          input.goal,
        )
      },
    }),
    act: define({
      schema: z.strictObject({
        test,
        action: z.enum(ACTIONS).describe(copy.action),
        why: z.string().min(1).max(NOTE_LIMIT).describe(copy.why),
        x: z.number().optional(),
        y: z.number().optional(),
        toX: z.number().optional(),
        toY: z.number().optional(),
        text: z.string().max(4000).optional(),
        url: z.string().max(4096).optional(),
        seconds: z.number().min(0.5).max(30).optional(),
      }),
      hints: { web: true },
      run: async ({ bench }, projectId, { test: id, ...input }) =>
        withSubject<CallToolResult>(seenResult(await bench.act(projectId, id, input)), input.why),
    }),
    finish: define({
      schema: z.strictObject({
        test,
        name: z.string().min(1).max(80).describe(copy.name),
        results: z.array(z.string().min(1).max(NOTE_LIMIT)).min(1).describe(copy.results),
        conclusion: z.string().min(1).max(3000).describe(copy.conclusion),
        scope: content.scope,
        note: content.note,
        passed: z.boolean().describe(copy.passed),
      }),
      hints: {},
      run: async ({ topics, bench, host }, projectId, input) => {
        const outlineId = bench.outlineOf(projectId, input.test)
        topics.requireSelected(projectId, outlineId)
        const dir = (await host.project(projectId))?.dir
        if (!dir) return errorResult(copyOf(hostCopy).noFolder)
        const { file, test: record } = await bench.finish(
          projectId,
          input.test,
          input.results,
          input.conclusion,
          input.passed,
          async (id) => path.join(dir, RECORDINGS_DIR, fileName(input.name, id)),
        )
        let assetId: string
        try {
          assetId = await host.saveRecording(
            projectId,
            path.relative(dir, file).split(path.sep).join('/'),
            await sha256Of(file),
          )
        } catch (error) {
          return errorResult(copy.kept((error as Error).message))
        }
        let id: string | undefined
        try {
          ;[id] = topics.addMaterials(projectId, outlineId, [
            {
              origin: 'test',
              state: 'used',
              kind: 'recording',
              text: input.conclusion,
              url: TopicMaterial.shape.url.safeParse(record.url).data,
              scope: input.scope,
              note: input.note,
              assetId,
              test: record,
              by: 'assistant',
            },
          ])
        } catch (error) {
          return errorResult(copy.onlyRecording(assetId, (error as Error).message))
        }
        await rm(file, { force: true })
        await rmdir(path.dirname(file)).catch(() => {})
        await bench.done(projectId, input.test)
        return withSubject<CallToolResult>(textResult(copy.recorded(id ?? '', assetId, record.seconds)), input.name)
      },
    }),
    cancel: define({
      schema: z.strictObject({ test }),
      hints: {},
      run: async ({ bench }, projectId, input) => {
        await bench.done(projectId, input.test)
        return textResult(copy.discarded)
      },
    }),
  }
}

async function checkAsset(host: McpDeps['host'], kind: (typeof SAVED_KINDS)[number], assetId: string | undefined) {
  if (!assetId) return
  const found = (await assetKinds(host.library, [assetId])).get(assetId)
  const wanted = kind === 'recording' ? 'video' : kind
  if ((wanted === 'image' || wanted === 'video') && found?.kind !== wanted)
    throw new RefusedError('invalid', copyOf(topicsCopy).assetKind(assetId))
}

export function listTools(): Tool[] {
  const titles = copyOf(toolTitlesCopy)
  const copy = say()
  return (Object.entries(definitions()) as [Key, Definition<z.ZodType>][]).map(([key, { schema, hints }]) => {
    const { $schema: _schema, ...inputSchema } = z.toJSONSchema(schema, { io: 'input' })
    return {
      name: TOOL[key],
      title: titles[key],
      description: copy[key],
      inputSchema: inputSchema as Tool['inputSchema'],
      annotations: {
        title: titles[key],
        readOnlyHint: hints.read === true,
        destructiveHint: false,
        idempotentHint: hints.read === true,
        openWorldHint: hints.web === true,
      },
    }
  })
}

export async function callTool(
  deps: McpDeps,
  name: string,
  args: unknown,
  project: string | null,
  threadId: string | null = null,
): Promise<CallToolResult> {
  const copy = say()
  const key = (Object.keys(TOOL) as Key[]).find((each) => TOOL[each] === name)
  if (!key) return errorResult(copy.unknown(name))
  const projectId = ProjectId.safeParse(project)
  if (!projectId.success) return errorResult(copy.noProject)
  const { schema, run } = definitions()[key]
  const input = schema.safeParse(args ?? {})
  if (!input.success) {
    const issue = input.error.issues[0]
    return errorResult(copy.badInput(`${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`.trim()))
  }
  try {
    if (!(await deps.host.projects()).some((each) => each.id === projectId.data)) return errorResult(copy.noProject)
    return await run(deps, projectId.data, input.data, threadId)
  } catch (error) {
    if (error instanceof RefusedError || error instanceof NotesError || error instanceof BenchError)
      return errorResult(error.message)
    return errorResult((error as Error).message)
  }
}

export function createMcpHandler(deps: McpDeps, version = '0.0.0') {
  return (request: Request): Promise<Response> =>
    withAgentLanguage(requestAgentLanguage(request.headers), () => handle(request))
  async function handle(request: Request): Promise<Response> {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
    const project = request.headers.get(PLUGIN_PROJECT_HEADER)
    const threadId = request.headers.get(TURN_THREAD_HEADER)
    const server = new Server(
      { name: 'dfs-topics', title: say().server, version },
      { capabilities: { tools: {} }, instructions: say().instructions },
    )
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: listTools() }))
    server.setRequestHandler(CallToolRequestSchema, async (call) =>
      callTool(deps, call.params.name, call.params.arguments, project, threadId),
    )
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    })
    await server.connect(transport)
    try {
      return await transport.handleRequest(request)
    } finally {
      await transport.close().catch(() => {})
      await server.close().catch(() => {})
    }
  }
}
