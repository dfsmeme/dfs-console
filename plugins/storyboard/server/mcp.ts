import {
  AssetId,
  audienceMeta,
  type BoardStyle,
  CLIMB_AUDIENCE,
  copyOf,
  createdMeta,
  ENGINE_NAMES,
  type FrameRef,
  frameRefText,
  MADE_KINDS,
  MATERIAL_MAKES,
  pageViewLink,
  parseClock,
  parseFrameRef,
  projectViewLink,
  STORYBOARD_PANEL_PARAM,
  STORYBOARD_PLUGIN_ID,
  STYLE_FREEDOMS,
  STYLES_LIMIT,
  STYLES_PLUGIN_ID,
  type Storyboard,
  type StoryboardMaterial,
  type StoryboardPanel,
  segmentText,
  type TopicBrief,
  withSubject,
} from '@dfs/contracts'
import { withRemoteAdoption } from '@dfs/plugin-server/adopt'
import { agentCopy, requestAgentLanguage, withAgentLanguage } from '@dfs/plugin-server/agent-language'
import { sameJsonValue } from '@dfs/plugin-server/records'
import { type AgentTurn, agentTurnOf } from '@dfs/plugin-server/turns'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import {
  CallToolRequestSchema,
  type CallToolResult,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js'
import { mcpText } from './agent-text/mcp.ts'
import { visualsText } from './agent-text/visuals.ts'
import { ClimbFault, type ClimbProposals } from './climb-service.ts'
import { fieldChanges } from './context-text.ts'
import { toolTitlesCopy } from './copy/tool-titles.ts'
import { problemText, visualsCopy } from './copy/visuals.ts'
import {
  brandLayer,
  freedomNote,
  inheritedNote,
  mainChanged,
  mainDeclined,
  mainUsage,
  mcpInstructions,
  noMain as noMainNote,
  noStyle,
} from './mcp-guide.ts'
import { type Op, styleIdsIn } from './ops.ts'
import { unplacedSentences } from './script.ts'
import type { Service } from './service.ts'
import { VisualFault, type Visuals, visualView } from './visuals.ts'

const say = () => agentCopy(mcpText)
const visualSay = () => agentCopy(visualsText)

export const TOOL = {
  getStoryboard: 'get_storyboard',
  getPanels: 'get_panels',
  addPanels: 'add_panels',
  updatePanel: 'update_panel',
  updateStoryboard: 'update_storyboard',
  arrange: 'arrange',
  linkMaterial: 'link_material',
  history: 'history',
  revert: 'revert',
  getClimbRound: 'get_climb_round',
  saveClimbRound: 'save_climb_round',
  requestVisual: 'request_visual',
  getVisuals: 'get_visuals',
  cancelVisual: 'cancel_visual',
} as const

const READ_TOOLS: ReadonlySet<string> = new Set([
  TOOL.getStoryboard,
  TOOL.getPanels,
  TOOL.history,
  TOOL.getClimbRound,
  TOOL.saveClimbRound,
  TOOL.getVisuals,
])

const READ_LIMIT = 20
const ARRANGE_ACTIONS = ['move', 'remove'] as const

function schemas() {
  const TEXT = { type: 'string' } as const
  const IDS = { type: 'array', items: TEXT } as const
  const VERSION = { type: 'integer', description: say().k104 } as const
  const AFTER = { type: ['string', 'null'], description: say().k103 } as const
  const STYLE_IDS = { type: 'array', items: TEXT, maxItems: STYLES_LIMIT } as const
  const BOARD_STYLE = {
    type: 'object',
    description: say().k101,
    properties: {
      main: { type: ['string', 'null'] },
      noMain: { type: 'boolean' },
      freedom: { type: 'string', enum: STYLE_FREEDOMS },
      styleIds: STYLE_IDS,
      notes: TEXT,
    },
    additionalProperties: false,
  } as const
  const REF = {
    type: 'string',
    description: say().k100,
  } as const
  const CLOCK = { type: ['number', 'string'], description: say().k99 } as const
  const SEGMENT = {
    type: ['object', 'null'],
    description: say().k98,
    properties: { start: CLOCK, end: CLOCK },
    required: ['start', 'end'],
    additionalProperties: false,
  } as const
  const TAKE = {
    type: ['object', 'null'],
    description: say().k97,
    properties: { assetId: TEXT, start: CLOCK, end: CLOCK },
    required: ['assetId', 'start', 'end'],
    additionalProperties: false,
  } as const
  const LINE = {
    type: 'object',
    description: say().k96,
    properties: { id: { type: 'string', description: say().k95 }, text: TEXT, take: TAKE },
    required: ['text'],
    additionalProperties: false,
  } as const
  const DOUBT = { type: 'string', description: say().k94 } as const
  const MAKE = { type: ['string', 'null'], enum: [...MATERIAL_MAKES, null], description: say().make } as const
  const MATERIALS = {
    type: 'array',
    description: say().k93,
    items: {
      type: 'object',
      properties: { id: TEXT, what: TEXT, ref: REF, segment: SEGMENT, doubt: DOUBT, make: MAKE },
      additionalProperties: false,
    },
  } as const
  const PANEL_FIELDS = {
    name: { type: 'string', description: say().k92 },
    lines: {
      type: 'array',
      items: { anyOf: [TEXT, LINE] },
      description: say().k91,
    },
    visual: {
      type: 'string',
      description: say().k89,
    },
    materials: MATERIALS,
    notes: { type: 'string', description: say().k88 },
  } as const
  const PANEL = {
    type: 'object',
    properties: { id: { type: 'string', description: say().k87 }, ...PANEL_FIELDS },
    additionalProperties: false,
  } as const
  const CLIMB_ID = { type: 'string', description: say().k81 } as const
  const CLIMB_LINES = { type: 'array', items: TEXT, description: say().k80 } as const
  const CLIMB_PANEL = {
    type: 'object',
    properties: {
      id: {
        type: 'string',
        description: say().k79,
      },
      from: { type: 'array', items: TEXT, description: say().k78 },
      name: TEXT,
      lines: CLIMB_LINES,
      visual: { type: 'string', description: say().k76 },
      materials: {
        type: 'array',
        description: say().k75,
        items: { type: 'object', properties: { id: TEXT, what: TEXT }, additionalProperties: false },
      },
      why: { type: 'string', description: say().k73 },
    },
    additionalProperties: false,
  } as const
  return {
    TEXT,
    IDS,
    VERSION,
    AFTER,
    STYLE_IDS,
    BOARD_STYLE,
    REF,
    CLOCK,
    SEGMENT,
    TAKE,
    LINE,
    DOUBT,
    MATERIALS,
    PANEL_FIELDS,
    PANEL,
    CLIMB_ID,
    CLIMB_LINES,
    CLIMB_PANEL,
  }
}

function tool(
  name: string,
  title: string,
  description: string,
  properties: Record<string, object>,
  required: string[],
  hints: { readOnly?: boolean; destructive?: boolean } = {},
): Tool {
  return {
    name,
    title,
    description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
    annotations: {
      title,
      readOnlyHint: hints.readOnly ?? false,
      destructiveHint: hints.destructive ?? false,
      idempotentHint: hints.readOnly ?? false,
      openWorldHint: false,
    },
  }
}

function climbTool(...args: Parameters<typeof tool>): Tool {
  return { ...tool(...args), _meta: audienceMeta(CLIMB_AUDIENCE) }
}

export function toolsFor(): Tool[] {
  const { TEXT, IDS, VERSION, AFTER, BOARD_STYLE, SEGMENT, DOUBT, PANEL_FIELDS, PANEL, CLIMB_ID, CLIMB_PANEL } =
    schemas()
  return [
    tool(TOOL.getStoryboard, copyOf(toolTitlesCopy).readStoryboard, say().k72, {}, [], { readOnly: true }),
    tool(
      TOOL.getPanels,
      copyOf(toolTitlesCopy).readPanels,
      say().k71(READ_LIMIT),
      { panels: { ...IDS, description: say().k70 } },
      ['panels'],
      { readOnly: true },
    ),
    tool(
      TOOL.addPanels,
      copyOf(toolTitlesCopy).addPanels,
      say().k69,
      { panels: { type: 'array', items: PANEL }, after: AFTER },
      ['panels'],
    ),
    tool(
      TOOL.updatePanel,
      copyOf(toolTitlesCopy).editPanel,
      say().k68,
      { panel: TEXT, version: VERSION, ...PANEL_FIELDS },
      ['panel', 'version'],
    ),
    tool(
      TOOL.updateStoryboard,
      copyOf(toolTitlesCopy).editStoryboard,
      say().k63,
      {
        version: VERSION,
        script: { type: 'string', description: say().k62 },
        style: BOARD_STYLE,
        width: { type: 'integer', description: say().k61 },
        height: { type: 'integer', description: say().k60 },
      },
      ['version'],
    ),
    tool(
      TOOL.arrange,
      copyOf(toolTitlesCopy).arrange,
      say().k59,
      {
        action: { type: 'string', enum: [...ARRANGE_ACTIONS] },
        id: { type: 'string', description: say().k58 },
        version: VERSION,
        after: AFTER,
      },
      ['action', 'id'],
      { destructive: true },
    ),
    tool(
      TOOL.linkMaterial,
      copyOf(toolTitlesCopy).linkAssets,
      say().k55,
      {
        material: TEXT,
        ref: { type: ['string', 'null'], description: say().k54 },
        panel: TEXT,
        segment: SEGMENT,
        doubt: DOUBT,
      },
      ['material', 'ref'],
    ),
    tool(
      TOOL.history,
      copyOf(toolTitlesCopy).viewHistory,
      say().k51,
      { id: { type: 'string', description: say().k50 }, version: { type: 'integer' } },
      ['id'],
      { readOnly: true },
    ),
    tool(
      TOOL.revert,
      copyOf(toolTitlesCopy).revertVersion,
      say().k49,
      {
        id: { type: 'string', description: say().k48 },
        to: { type: 'integer', description: say().k47 },
        version: VERSION,
      },
      ['id', 'to', 'version'],
    ),
    climbTool(
      TOOL.getClimbRound,
      copyOf(toolTitlesCopy).readClimbRound,
      say().k45,
      { climb: CLIMB_ID, round: { type: 'integer' } },
      ['climb'],
      { readOnly: true },
    ),
    climbTool(
      TOOL.saveClimbRound,
      copyOf(toolTitlesCopy).saveClimbRound,
      say().k44,
      {
        climb: CLIMB_ID,
        round: { type: 'integer', description: say().k43 },
        panels: { type: 'array', items: CLIMB_PANEL },
      },
      ['climb', 'round', 'panels'],
    ),
    tool(
      TOOL.requestVisual,
      copyOf(toolTitlesCopy).requestVisual,
      visualSay().request,
      {
        material: { type: 'string', description: visualSay().material },
        kind: { type: 'string', enum: MADE_KINDS, description: visualSay().kind },
        photo: { type: 'string', description: visualSay().photo },
        audio: { type: 'string', description: visualSay().audio },
        image: { type: 'string', description: visualSay().image },
        prompt: { type: 'string', description: visualSay().prompt },
        seconds: { type: 'integer', description: visualSay().seconds },
        purpose: { type: 'string', description: visualSay().purpose },
      },
      ['material', 'kind', 'purpose'],
    ),
    tool(
      TOOL.getVisuals,
      copyOf(toolTitlesCopy).getVisuals,
      visualSay().get,
      { id: { type: 'string', description: visualSay().id } },
      [],
      { readOnly: true },
    ),
    tool(
      TOOL.cancelVisual,
      copyOf(toolTitlesCopy).cancelVisual,
      visualSay().cancel,
      { id: { type: 'string', description: visualSay().id } },
      ['id'],
    ),
  ]
}

type Args = Record<string, unknown>

function present(fields: Args) {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null && value !== ''))
}

function styleLink(id: string) {
  return pageViewLink(STYLES_PLUGIN_ID, { params: { style: id } })
}

function textResult(value: unknown, meta: Record<string, unknown> | null = null): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], ...(meta ? { _meta: meta } : {}) }
}

function errorResult(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

class ToolError extends Error {}

function topicView({ title, brief, outline, materials }: TopicBrief) {
  return { note: say().topic, title, ...(brief ? { brief } : {}), outline, materials }
}

function str(args: Args, field: string): string {
  const value = args[field]
  if (typeof value !== 'string' || !value) throw new ToolError(say().k42(field))
  return value
}

function int(args: Args, field: string): number {
  const value = args[field]
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new ToolError(say().k41(field))
  return value
}

function only(args: Args, fields: readonly string[]) {
  return Object.fromEntries(fields.filter((field) => args[field] !== undefined).map((field) => [field, args[field]]))
}

function materialRef(text: unknown, what: string) {
  if (text === null || text === undefined || text === '') return null
  const ref: FrameRef | null = typeof text === 'string' ? parseFrameRef(text) : null
  if (ref?.kind === 'asset') return { kind: 'asset', assetId: ref.assetId }
  if (ref?.kind === 'file') return { kind: 'file', path: ref.path }
  throw new ToolError(say().k40(what))
}

function segmentOf(value: unknown, what: string) {
  if (value === null || value === undefined) return null
  const given = value as Args
  const start = parseClock(given?.start)
  const end = parseClock(given?.end)
  if (start === null || end === null) throw new ToolError(say().k39(what))
  return { start, end }
}

function takeOf(value: unknown, what: string) {
  if (value === null) return null
  const given = (value ?? {}) as Args
  const asset = typeof given.assetId === 'string' ? given.assetId.trim().replace(/^asset:/, '') : ''
  const start = parseClock(given.start)
  const end = parseClock(given.end)
  if (!asset || start === null || end === null) throw new ToolError(say().k38(what))
  return { assetId: asset, start, end }
}

function lineOf(item: unknown) {
  if (item === null || typeof item !== 'object') return item
  const given = item as Args
  const what = say().k37(String(given.text ?? '').slice(0, 12))
  return { ...only(given, ['id', 'text']), ...(given.take !== undefined ? { take: takeOf(given.take, what) } : {}) }
}

export function materialFields(item: Args, before: StoryboardMaterial | undefined) {
  const what = String(item.id ?? item.what ?? say().k36)
  const ref = item.ref === undefined && before ? before.ref : materialRef(item.ref, what)
  const same = before !== undefined && sameJsonValue(before.ref, ref)
  return {
    ...(before ?? {}),
    ...only(item, ['id', 'what']),
    ref,
    segment: item.segment !== undefined ? segmentOf(item.segment, what) : same ? before.segment : null,
    doubt: item.doubt !== undefined ? String(item.doubt ?? '') : same ? before.doubt : '',
    make: ref ? undefined : item.make === undefined ? before?.make : (item.make ?? undefined),
  }
}

function panelFields(args: Args, old?: StoryboardPanel) {
  const fields: Args = only(args, Object.keys(schemas().PANEL_FIELDS))
  if (Array.isArray(fields.lines)) fields.lines = fields.lines.map(lineOf)
  if (Array.isArray(fields.materials))
    fields.materials = fields.materials.map((item: Args) =>
      materialFields(
        item ?? {},
        old?.materials.find((material) => material.id === item?.id),
      ),
    )
  return fields
}

function ids(args: Args, field: string): string[] {
  const value = args[field]
  if (!Array.isArray(value) || value.length === 0) throw new ToolError(say().k35(field))
  return value.map(String)
}

export interface ToolExtras {
  topics?: { brief(): Promise<TopicBrief | null> }
  visuals?: Visuals
}

export class StoryboardTools {
  readonly #service: Service
  readonly #turn: AgentTurn | null
  readonly #climbs: ClimbProposals | null
  readonly #extras: ToolExtras

  constructor(service: Service, turn: AgentTurn | null, climbs: ClimbProposals | null = null, extras: ToolExtras = {}) {
    this.#service = service
    this.#turn = turn
    this.#climbs = climbs
    this.#extras = extras
  }

  async call(name: string, raw: unknown): Promise<CallToolResult> {
    const args = raw && typeof raw === 'object' ? (raw as Args) : {}
    try {
      if (!READ_TOOLS.has(name) && this.#turn && this.#climbs) {
        const refused = await this.#climbs.guard(this.#turn.threadId)
        if (refused) return errorResult(refused)
      }
      const subject = this.#subject(name, args)
      return withSubject(await this.#run(name, args), subject)
    } catch (error) {
      if (error instanceof ToolError || error instanceof ClimbFault) return errorResult(error.message)
      if (error instanceof VisualFault) return errorResult(problemText(agentCopy(visualsCopy), error.problem))
      throw error
    }
  }

  #climbsOrFail() {
    if (!this.#climbs) throw new ToolError(say().k34)
    return this.#climbs
  }

  async #climbRound(args: Args) {
    const round = args.round === undefined || args.round === null ? null : int(args, 'round')
    return textResult(await this.#climbsOrFail().round(str(args, 'climb'), round))
  }

  async #saveClimbRound(args: Args) {
    if (!this.#turn) return errorResult(say().k33)
    const saved = await this.#climbsOrFail().save(
      this.#turn.threadId,
      str(args, 'climb'),
      int(args, 'round'),
      args.panels,
    )
    return textResult(saved)
  }

  #visuals() {
    const { visuals } = this.#extras
    if (!visuals) throw new VisualFault('noProject')
    return visuals
  }

  #visual(job: Parameters<typeof visualView>[0]) {
    const { files, test, linked, at, problem, cancel, assetId, seconds, aspect, progress, ahead, what, ...rest } =
      visualView(job, agentCopy(visualsCopy))
    const { panelId, materialId, canCancel: _canCancel, leftover: _leftover, ...shown } = rest
    return {
      ...shown,
      ...present({ what, seconds, aspect, progress, ahead, cancel, problem, assetId }),
      panel: panelId,
      material: materialId,
      ...Object.fromEntries(files.map((file) => [file.role, file.assetId])),
      ...(assetId ? { linked } : {}),
      ...(test ? { note: visualSay().testService } : {}),
      requestedAt: new Date(at).toISOString(),
    }
  }

  async #requestVisual(args: Args) {
    const kind = args.kind
    if (kind !== 'aroll' && kind !== 'broll') throw new ToolError(visualSay().needKind)
    const roles = kind === 'aroll' ? (['photo', 'audio'] as const) : (['image'] as const)
    const given = (field: string) => String(args[field] ?? '').trim()
    for (const field of ['photo', 'audio', 'image', 'seconds']) {
      const used = (roles as readonly string[]).includes(field) || (field === 'seconds' && kind === 'broll')
      if (!used && given(field)) throw new ToolError(visualSay().notFor(field, kind))
    }
    const files = roles.flatMap((role) => {
      const assetId = given(role).replace(/^asset:/, '')
      if (!assetId && role === 'image') return []
      if (!AssetId.safeParse(assetId).success) throw new ToolError(visualSay().needAsset(role))
      return [{ role, assetId }]
    })
    const purpose = given('purpose')
    if (!purpose) throw new ToolError(visualSay().needText('purpose'))
    const job = await this.#visuals().request(
      {
        material: str(args, 'material'),
        kind,
        files,
        prompt: given('prompt'),
        purpose,
        seconds: args.seconds === undefined || args.seconds === null ? null : Number(args.seconds),
      },
      this.#turn?.threadId ?? null,
    )
    return textResult({ ...this.#visual(job), next: visualSay().waiting, ...this.#link(job.panelId) })
  }

  async #run(name: string, args: Args): Promise<CallToolResult> {
    switch (name) {
      case TOOL.getStoryboard: {
        const [topic] = await Promise.all([this.#extras.topics?.brief(), this.#service.refreshStyles()])
        return textResult({ ...this.#storyboard(), ...(topic ? { topic: topicView(topic) } : {}) })
      }
      case TOOL.getPanels: {
        const wanted = [...new Set(ids(args, 'panels').map((id) => this.#panel(id).id))]
        await this.#service.refreshStyles()
        const { board } = this.#service
        const panels = wanted.slice(0, READ_LIMIT).map((id) => this.#panel(id))
        return textResult({
          size: { width: board.width, height: board.height },
          ...this.#mainStyle(board),
          panels: panels.map((panel) => this.#panelView(board, panel)),
          ...(wanted.length > READ_LIMIT ? { more: say().k110(wanted.slice(READ_LIMIT).join(say().k32)) } : {}),
        })
      }
      case TOOL.addPanels: {
        if (!Array.isArray(args.panels) || args.panels.length === 0) return errorResult(say().k31)
        const panels = (args.panels as Args[]).map((panel) => ({
          ...panelFields(panel ?? {}),
          ...only(panel ?? {}, ['id']),
        }))
        return this.#write([{ op: 'add_panels', panels, ...only(args, ['after']) }])
      }
      case TOOL.updatePanel: {
        const panel = this.#panel(str(args, 'panel'))
        const version = int(args, 'version')
        return this.#write([{ op: 'update_panel', id: panel.id, version, ...panelFields(args, panel) }])
      }
      case TOOL.updateStoryboard:
        return this.#updateStoryboard(args)
      case TOOL.arrange:
        return this.#arrange(args)
      case TOOL.linkMaterial: {
        const material = str(args, 'material')
        const segment = args.segment === undefined ? {} : { segment: segmentOf(args.segment, material) }
        return this.#write([
          {
            op: 'link_material',
            id: material,
            ref: materialRef(args.ref, material),
            ...only(args, ['panel', 'doubt']),
            ...segment,
          },
        ])
      }
      case TOOL.history:
        return this.#history(args)
      case TOOL.revert: {
        const op = this.#service.revertOp(str(args, 'id'), int(args, 'to'), int(args, 'version'))
        if (typeof op === 'string') return errorResult(op)
        return this.#write([op])
      }
      case TOOL.getClimbRound:
        return this.#climbRound(args)
      case TOOL.saveClimbRound:
        return this.#saveClimbRound(args)
      case TOOL.requestVisual:
        return this.#requestVisual(args)
      case TOOL.getVisuals: {
        const visuals = this.#visuals()
        const jobs = args.id === undefined ? visuals.recent() : [visuals.get(str(args, 'id'))]
        return textResult({ visuals: jobs.map((job) => this.#visual(job)) })
      }
      case TOOL.cancelVisual:
        return textResult(this.#visual(this.#visuals().cancel(str(args, 'id'))))
      default:
        return errorResult(say().k29(name))
    }
  }

  async #updateStoryboard(args: Args) {
    const before = this.#service.board.style
    const given = args.style ? boardStyleOf(before, args.style as Args) : null
    if (given) {
      await this.#service.learnStyles(given.styleIds)
      const plain = given.styleIds.filter(
        (id) => !before.styleIds.includes(id) && this.#service.style(id).brand === false,
      )
      if (plain.length)
        return errorResult(say().k109(plain.map((id) => this.#service.style(id).name ?? id).join(say().k28)))
    }
    const changedMain = given !== null && given.main !== null && given.main !== before.main
    return this.#write(
      [
        {
          op: 'update_board',
          version: int(args, 'version'),
          ...only(args, ['width', 'height', 'script']),
          ...(given ? { style: given } : {}),
        },
      ],
      changedMain && this.#service.board.panels.length ? { next: mainChanged() } : {},
    )
  }

  #mainStyle(board: Storyboard) {
    const { main, noMain } = board.style
    const from = board.inheritedStyle?.name ?? null
    if (noMain)
      return {
        mainStyle: mainDeclined(),
        ...(board.inheritedStyle ? { inherited: inheritedNote(from, null) } : {}),
      }
    if (!main) return { mainStyleMissing: noMainNote() }
    const style = this.#service.style(main)
    return {
      ...(board.inheritedStyle ? { inherited: inheritedNote(from, style.name ?? main) } : {}),
      mainStyle: {
        styleId: main,
        name: style.name ?? say().k27,
        link: styleLink(main),
        ...(style.deleted ? { deleted: true } : {}),
        ...(style.problem ? { problem: say().k26(style.problem) } : {}),
        usage: mainUsage(),
        freedom: freedomNote(board.style.freedom ?? 'balanced'),
      },
    }
  }

  #arrange(args: Args) {
    const action = String(args.action)
    if (!(ARRANGE_ACTIONS as readonly string[]).includes(action))
      return errorResult(say().k108(ARRANGE_ACTIONS.join(say().k25)))
    const id = this.#panel(str(args, 'id')).id
    if (action === 'remove') return this.#write([{ op: 'remove_panel', id, ...only(args, ['version']) }])
    return this.#write([{ op: 'move_panel', id, ...only(args, ['after']) }])
  }

  #panel(id: string): StoryboardPanel {
    const panel = this.#service.findPanel(id)
    if (!panel) throw new ToolError(say().k24(id))
    return panel
  }

  #link(id: string | null) {
    const { projectId } = this.#service
    if (!projectId) return {}
    const params: Record<string, string> = id ? { [STORYBOARD_PANEL_PARAM]: id } : {}
    return { link: projectViewLink(projectId, { window: STORYBOARD_PLUGIN_ID, params }) }
  }

  #layers(board: Storyboard, full: boolean) {
    return this.#service.layerViews(board).map((layer, at) => {
      if (layer.kind === 'notes') return { level: at + 1, notes: layer.notes }
      const { id, name, look, brand, deleted, problem } = layer.style
      const role = brand === true ? brandLayer() : layer.main ? say().k20 : null
      return {
        level: at + 1,
        styleId: id,
        name,
        brand: brand ?? say().k19,
        ...(role ? { role } : {}),
        ...(deleted ? { deleted: true } : {}),
        ...(problem ? { problem: say().k18(problem) } : full ? { look } : {}),
      }
    })
  }

  #engine() {
    const { project, problem } = this.#service.engine()
    return {
      engine: project
        ? { engine: project.engine, engineName: ENGINE_NAMES[project.engine], dir: project.dir }
        : { problem: say().k17(problem) },
    }
  }

  #missing(panel: StoryboardPanel) {
    const todo = panel.materials
      .filter((material) => material.ref === null)
      .map((material) => ({ material: material.id, what: material.what }))
    const gone = new Set<string>()
    const refs = panel.materials.flatMap((material) => (material.ref ? [{ ...material.ref, at: null }] : []))
    for (const ref of refs) {
      const { missing } = this.#service.resolve(ref, panel)
      if (missing) gone.add(say().k16(frameRefText(ref), missing))
    }
    return { todo, gone: [...gone] }
  }

  #brief(board: Storyboard, panel: StoryboardPanel) {
    const at = board.panels.indexOf(panel)
    return {
      id: panel.id,
      number: at + 1,
      ...(panel.name ? { name: panel.name } : {}),
      version: panel.version,
      lines: panel.lines,
      visual: panel.visual,
      notes: panel.notes,
      ...this.#link(panel.id),
    }
  }

  #storyboard() {
    const { board } = this.#service
    return {
      version: board.version,
      size: { width: board.width, height: board.height },
      script: board.script,
      ...this.#unplaced(board),
      ...this.#mainStyle(board),
      style: this.#layers(board, false),
      ...this.#engine(),
      panels: board.panels.map((panel) => {
        const { todo, gone } = this.#missing(panel)
        return {
          ...this.#brief(board, panel),
          materials: this.#materials(panel),
          ...(todo.length ? { missingMaterials: todo } : {}),
          ...(gone.length ? { goneMaterials: gone } : {}),
        }
      }),
      ...this.#link(null),
    }
  }

  #unplaced(board: Storyboard) {
    const unplaced = unplacedSentences(board.script, board.panels)
    return unplaced.length ? { unplaced } : {}
  }

  #materials(panel: StoryboardPanel) {
    return panel.materials.map((material) => {
      const { id, what, ref, segment, doubt, make } = material
      const problem = this.#service.segmentProblemOf(material)
      return {
        id,
        what,
        ref: ref ? frameRefText({ ...ref, at: null }) : null,
        ...(ref ? { name: this.#service.resolve({ ...ref, at: null }, panel).label } : {}),
        ...(segment ? { segment: { ...segment, text: segmentText(segment) } } : {}),
        ...(problem ? { segmentProblem: problem } : {}),
        ...(doubt ? { doubt } : {}),
        ...(make ? { make } : {}),
      }
    })
  }

  #panelView(board: Storyboard, panel: StoryboardPanel) {
    const { gone } = this.#missing(panel)
    const style = this.#layers(board, true)
    return {
      ...this.#brief(board, panel),
      style,
      ...(style.length || board.style.noMain ? {} : { styleMissing: noStyle() }),
      boardStyle: board.style,
      materials: this.#materials(panel),
      ...(gone.length ? { goneMaterials: gone } : {}),
    }
  }

  async #write(ops: Op[], extra: Record<string, string> = {}): Promise<CallToolResult> {
    await this.#service.learnStyles(styleIdsIn(ops))
    const adopted = await this.#service.adopt(ops, this.#turn?.threadId ?? null)
    if (!adopted.ok) return errorResult(adopted.error)
    const before = new Set(this.#service.board.panels.map((panel) => panel.id))
    const result = this.#service.agentWrite(ops, this.#turn)
    if (!result.ok) return errorResult(result.error)
    const { board } = result
    if (board.panels.some((panel) => panel.materials.some((material) => material.segment)))
      await this.#service.refreshAssets()
    const firstAdded = board.panels.find((panel) => !before.has(panel.id))
    const touched = new Set(result.touched)
    const panels = board.panels
      .filter((panel) => touched.has(`panel:${panel.id}`))
      .map((panel) => {
        const at = board.panels.indexOf(panel)
        return {
          id: panel.id,
          number: at + 1,
          version: panel.version,
          lines: panel.lines,
          materials: this.#materials(panel).map(({ id, what, segment, segmentProblem, doubt }) => ({
            id,
            what,
            ...(segment ? { segment: segment.text } : {}),
            ...(segmentProblem ? { segmentProblem } : {}),
            ...(doubt ? { doubt } : {}),
          })),
          ...this.#link(panel.id),
        }
      })
    const created = firstAdded
      ? createdMeta([{ window: STORYBOARD_PLUGIN_ID, params: { [STORYBOARD_PANEL_PARAM]: firstAdded.id } }])
      : null
    return textResult(
      {
        ok: true,
        version: board.version,
        ...(result.touched.length ? {} : { note: say().k15 }),
        panels,
        ...this.#unplaced(board),
        ...(result.removed.length ? { removed: result.removed } : {}),
        ...(firstAdded && !board.style.main && !board.style.noMain ? { mainStyleMissing: noMainNote() } : {}),
        ...extra,
      },
      created,
    )
  }

  #subject(name: string, args: Args) {
    const titles = copyOf(toolTitlesCopy)
    const panelNumber = (id: unknown) => {
      const at = this.#service.board.panels.findIndex((panel) => panel.id === id)
      return at < 0 ? null : titles.panelSubject(at + 1)
    }
    switch (name) {
      case TOOL.updatePanel:
        return panelNumber(args.panel)
      default:
        return null
    }
  }

  #history(args: Args): CallToolResult {
    const id = str(args, 'id')
    const versions = this.#service.storedVersions(id)
    if (versions.length === 0) return errorResult(say().k9(id))
    if (args.version !== undefined) {
      const found = versions.find((item) => item.version === args.version)
      return found ? textResult(found) : errorResult(say().k8(id, String(args.version)))
    }
    return textResult({
      id,
      versions: versions.map(({ version, by, at }) => ({
        version,
        by: by === 'owner' ? say().k7 : say().k6,
        at: new Date(at).toISOString(),
      })),
      ...this.#sinceYours(versions),
    })
  }

  #sinceYours(versions: ReturnType<Service['storedVersions']>) {
    const latest = versions.at(-1)
    if (!latest || latest.by === 'agent') return {}
    const yours = versions.findLast((item) => item.by === 'agent')
    if (!yours) return { sinceYours: { note: say().k5 } }
    const changes = fieldChanges(yours.content as Record<string, unknown>, latest.content as Record<string, unknown>)
    return { sinceYours: { yours: yours.version, now: latest.version, changes } }
  }
}

function boardStyleOf(before: BoardStyle, given: Args): BoardStyle {
  const main =
    given.main === undefined ? before.main : given.main === null || given.main === '' ? null : String(given.main)
  if (main !== null && given.noMain === true) throw new ToolError(say().k1)
  const noMain = given.noMain === undefined ? before.noMain && main === null : given.noMain === true
  return {
    ...before,
    ...only(given, ['styleIds', 'notes', 'freedom']),
    main: noMain ? null : main,
    noMain,
  } as BoardStyle
}

export function createMcpHandler(
  service: Service,
  version = '0.0.0',
  climbs: ClimbProposals | null = null,
  extras: ToolExtras = {},
) {
  return (request: Request): Promise<Response> =>
    withAgentLanguage(requestAgentLanguage(request.headers), () =>
      withRemoteAdoption(request.headers, () => handle(request)),
    )
  async function handle(request: Request): Promise<Response> {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
    const tools = new StoryboardTools(service, agentTurnOf(request.headers), climbs, extras)
    const server = new Server(
      { name: 'dfs-storyboard', title: say().k0, version },
      { capabilities: { tools: {} }, instructions: mcpInstructions() },
    )
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: toolsFor() }))
    server.setRequestHandler(CallToolRequestSchema, (call) => tools.call(call.params.name, call.params.arguments))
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
