import {
  audienceMeta,
  type BoardStyle,
  BUILD_STATUS_LABELS,
  CLIMB_AUDIENCE,
  copyOf,
  createdMeta,
  DESIGN_STATUS_LABELS,
  type DesignStatus,
  ENGINE_NAMES,
  type FrameRef,
  frameRefText,
  listSeparator,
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
  type StoryboardShot,
  segmentText,
  shotLines,
  shotNumber,
  uncoveredLines,
  withSubject,
} from '@dfs/contracts'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import {
  CallToolRequestSchema,
  type CallToolResult,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js'
import { shotSeconds } from '../shared/animatic.ts'
import { sameJsonValue } from '../shared/json.ts'
import { agentCopy, requestAgentLanguage, withAgentLanguage } from './agent-language.ts'
import { mcpText } from './agent-text/mcp.ts'
import { panelDesign, shotDesign } from './build-diff.ts'
import { ClimbFault, type ClimbProposals } from './climb-service.ts'
import { fieldChanges } from './context-text.ts'
import { toolTitlesCopy } from './copy/tool-titles.ts'
import { frameRefs } from './frame-html.ts'
import {
  brandLayer,
  drawnNext,
  freedomNote,
  inheritedNote,
  keyframeFormat,
  lookAgain,
  lookLayer,
  mainChanged,
  mainDeclined,
  mainUsage,
  mcpInstructions,
  noMain as noMainNote,
  noStyle,
  seeExamples,
  uncovered,
} from './mcp-guide.ts'
import { type Op, styleIdsIn } from './ops.ts'
import { unplacedSentences } from './script.ts'
import { type AgentTurn, agentTurnOf, type FoundShot, type PanelBuild, type Service } from './service.ts'

const say = () => agentCopy(mcpText)

export const TOOL = {
  getStoryboard: 'get_storyboard',
  getPanels: 'get_panels',
  addPanels: 'add_panels',
  updatePanel: 'update_panel',
  addShots: 'add_shots',
  updateShot: 'update_shot',
  updateStoryboard: 'update_storyboard',
  arrange: 'arrange',
  linkMaterial: 'link_material',
  look: 'look_at_keyframes',
  history: 'history',
  revert: 'revert',
  markBuilt: 'mark_built',
  getClimbRound: 'get_climb_round',
  saveClimbRound: 'save_climb_round',
} as const

const READ_TOOLS: ReadonlySet<string> = new Set([
  TOOL.getStoryboard,
  TOOL.getPanels,
  TOOL.look,
  TOOL.history,
  TOOL.getClimbRound,
  TOOL.saveClimbRound,
])

const FRAMES_LIMIT = 8
const READ_LIMIT = 20
const ARRANGE_ACTIONS = ['move', 'remove'] as const

function schemas() {
  const TEXT = { type: 'string' } as const
  const IDS = { type: 'array', items: TEXT } as const
  const VERSION = { type: 'integer', description: say().k104 } as const
  const AFTER = { type: ['string', 'null'], description: say().k103 } as const
  const STYLE_IDS = { type: 'array', items: TEXT, maxItems: STYLES_LIMIT } as const
  const PANEL_STYLE = {
    type: 'object',
    description: say().k102,
    properties: { styleIds: STYLE_IDS, notes: TEXT },
    additionalProperties: false,
  } as const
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
  const MATERIALS = {
    type: 'array',
    description: say().k93,
    items: {
      type: 'object',
      properties: { id: TEXT, what: TEXT, ref: REF, segment: SEGMENT, doubt: DOUBT },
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
    seconds: { type: ['number', 'null'], description: say().k90 },
    visual: {
      type: 'string',
      description: say().k89,
    },
    style: PANEL_STYLE,
    materials: MATERIALS,
    notes: { type: 'string', description: say().k88 },
  } as const
  const PANEL = {
    type: 'object',
    properties: { id: { type: 'string', description: say().k87 }, ...PANEL_FIELDS },
    additionalProperties: false,
  } as const
  const SHOT_FIELDS = {
    lines: {
      type: 'array',
      items: TEXT,
      description: say().k86,
    },
    html: {
      type: 'string',
      description: say().k85,
    },
    motion: { type: 'string', description: say().k84 },
    transition: {
      type: 'string',
      description: say().k83,
    },
  } as const
  const SHOT = {
    type: 'object',
    properties: { id: { type: 'string', description: say().k82 }, ...SHOT_FIELDS },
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
      seconds: { type: 'number', description: say().k77 },
      visual: { type: 'string', description: say().k76 },
      materials: {
        type: 'array',
        description: say().k75,
        items: { type: 'object', properties: { id: TEXT, what: TEXT }, additionalProperties: false },
      },
      shots: {
        type: 'array',
        description: say().k74,
        items: {
          type: 'object',
          properties: { id: TEXT, lines: CLIMB_LINES, motion: TEXT, transition: TEXT },
          additionalProperties: false,
        },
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
    PANEL_STYLE,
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
    SHOT_FIELDS,
    SHOT,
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
  const {
    TEXT,
    IDS,
    VERSION,
    AFTER,
    BOARD_STYLE,
    SEGMENT,
    DOUBT,
    PANEL_FIELDS,
    PANEL,
    SHOT_FIELDS,
    SHOT,
    CLIMB_ID,
    CLIMB_PANEL,
  } = schemas()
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
      TOOL.addShots,
      copyOf(toolTitlesCopy).addShots,
      say().k67(keyframeFormat()),
      {
        panel: { type: 'string', description: say().k66 },
        shots: { type: 'array', items: SHOT },
        after: { type: ['string', 'null'], description: say().k65 },
      },
      ['panel', 'shots'],
    ),
    tool(
      TOOL.updateShot,
      copyOf(toolTitlesCopy).editShot,
      say().k64,
      { shot: TEXT, version: VERSION, ...SHOT_FIELDS },
      ['shot', 'version'],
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
        panel: { type: 'string', description: say().k57 },
        lines: { ...SHOT_FIELDS.lines, description: say().k56 },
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
      TOOL.look,
      copyOf(toolTitlesCopy).viewKeyframes,
      say().k53(FRAMES_LIMIT),
      { ids: { ...IDS, description: say().k52 } },
      ['ids'],
      { readOnly: true },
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
    tool(
      TOOL.markBuilt,
      copyOf(toolTitlesCopy).markBuilt,
      say().k46,
      {
        shots: {
          type: 'array',
          items: {
            type: 'object',
            properties: { shot: TEXT, picture: TEXT },
            required: ['shot', 'picture'],
            additionalProperties: false,
          },
        },
      },
      ['shots'],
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
  ]
}

type Args = Record<string, unknown>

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
  }
}

function panelFields(args: Args, old?: StoryboardPanel) {
  const fields: Args = only(args, Object.keys(schemas().PANEL_FIELDS))
  if (fields.style && old) fields.style = { ...old.style, ...(fields.style as object) }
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

export class StoryboardTools {
  readonly #service: Service
  readonly #turn: AgentTurn | null
  readonly #climbs: ClimbProposals | null

  constructor(service: Service, turn: AgentTurn | null, climbs: ClimbProposals | null = null) {
    this.#service = service
    this.#turn = turn
    this.#climbs = climbs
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

  async #run(name: string, args: Args): Promise<CallToolResult> {
    switch (name) {
      case TOOL.getStoryboard:
        await this.#service.refreshStyles()
        return textResult(this.#storyboard())
      case TOOL.getPanels: {
        const wanted = [...new Set(ids(args, 'panels').map((id) => this.#panelOf(id).id))]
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
      case TOOL.addShots: {
        const panel = this.#panel(str(args, 'panel'))
        if (!Array.isArray(args.shots) || args.shots.length === 0) return errorResult(say().k30)
        const shots = (args.shots as Args[]).map((shot) =>
          only(shot ?? {}, ['id', ...Object.keys(schemas().SHOT_FIELDS)]),
        )
        return this.#write([{ op: 'add_shots', panel: panel.id, shots, ...only(args, ['after']) }])
      }
      case TOOL.updateShot: {
        const { shot } = this.#shot(str(args, 'shot'))
        const fields = only(args, Object.keys(schemas().SHOT_FIELDS))
        return this.#write([{ op: 'update_shot', id: shot.id, version: int(args, 'version'), ...fields }])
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
      case TOOL.look:
        return this.#look(ids(args, 'ids'))
      case TOOL.history:
        return this.#history(args)
      case TOOL.revert: {
        const op = this.#service.revertOp(str(args, 'id'), int(args, 'to'), int(args, 'version'))
        if (typeof op === 'string') return errorResult(op)
        return this.#write([op])
      }
      case TOOL.markBuilt:
        return this.#markBuilt(args)
      case TOOL.getClimbRound:
        return this.#climbRound(args)
      case TOOL.saveClimbRound:
        return this.#saveClimbRound(args)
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
    const id = str(args, 'id')
    const isShot = this.#service.findShot(id) !== null
    if (!isShot) this.#panel(id)
    if (action === 'remove')
      return this.#write([{ op: isShot ? 'remove_shot' : 'remove_panel', id, ...only(args, ['version']) }])
    if (!isShot) return this.#write([{ op: 'move_panel', id, ...only(args, ['after']) }])
    return this.#write([{ op: 'move_shot', id, ...only(args, ['after', 'panel', 'lines']) }])
  }

  #panel(id: string): StoryboardPanel {
    const panel = this.#service.findPanel(id)
    if (!panel) throw new ToolError(say().k24(id))
    return panel
  }

  #shot(id: string): FoundShot {
    const found = this.#service.findShot(id)
    if (!found) throw new ToolError(say().k23(id))
    return found
  }

  #panelOf(id: string): StoryboardPanel {
    return this.#service.findShot(id)?.panel ?? this.#panel(id)
  }

  #link(id: string | null) {
    const { projectId } = this.#service
    if (!projectId) return {}
    const params: Record<string, string> = id ? { [STORYBOARD_PANEL_PARAM]: id } : {}
    return { link: projectViewLink(projectId, { window: STORYBOARD_PLUGIN_ID, params }) }
  }

  #layers(board: Storyboard, panel: StoryboardPanel | null, full: boolean) {
    return this.#service.layerViews(board, panel).map((layer, at) => {
      const from = layer.from === 'panel' ? say().k22 : say().k21
      if (layer.kind === 'notes') return { level: at + 1, from, notes: layer.notes }
      const { id, name, look, brand, deleted, lookExamples, problem } = layer.style
      const role = brand === true ? brandLayer() : layer.main ? say().k20 : brand === false ? lookLayer() : null
      return {
        level: at + 1,
        from,
        styleId: id,
        name,
        brand: brand ?? say().k19,
        ...(role ? { role } : {}),
        ...(deleted ? { deleted: true } : {}),
        ...(problem ? { problem: say().k18(problem) } : full ? { look } : {}),
        ...(lookExamples ? { lookExamples, seeExamples: seeExamples() } : {}),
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
    const refs = [
      ...panel.materials.flatMap((material) => (material.ref ? [{ ...material.ref, at: null }] : [])),
      ...panel.shots.flatMap((shot) => frameRefs(shot.html)),
    ]
    for (const ref of refs) {
      const { missing } = this.#service.resolve(ref, panel)
      if (missing && ref.kind !== 'material') gone.add(say().k16(frameRefText(ref), missing))
    }
    return { todo, gone: [...gone] }
  }

  #build(build: PanelBuild | null) {
    if (!build) return { build: copyOf(BUILD_STATUS_LABELS).none }
    return {
      build: copyOf(BUILD_STATUS_LABELS)[build.status],
      ...(build.status === 'stale' ? { buildChanges: build.changes.full } : {}),
    }
  }

  #design(status: DesignStatus, changes: readonly string[]) {
    return {
      design: copyOf(DESIGN_STATUS_LABELS)[status],
      ...(status === 'stale' ? { designChanges: changes } : {}),
    }
  }

  #shotBrief(board: Storyboard, panel: StoryboardPanel, shot: StoryboardShot, full: boolean) {
    const at = board.panels.indexOf(panel)
    const { status, changes } = shotDesign(panel, shot)
    return {
      id: shot.id,
      number: shotNumber(at, panel.shots.indexOf(shot)),
      version: shot.version,
      picture: this.#service.pictureOf(board, panel, shot),
      lines: shot.lines,
      ...this.#voiceSeconds(panel, shot),
      motion: shot.motion,
      transition: shot.transition,
      ...this.#design(status, changes.full),
      ...this.#build(this.#service.shotBuild(board, panel, shot)),
      ...(full ? { html: shot.html } : { hasKeyframe: shot.html !== '' }),
    }
  }

  #voiceSeconds(panel: StoryboardPanel, shot: StoryboardShot) {
    const seconds = shotSeconds(shotLines(panel, shot), {
      hasVoice: panel.lines.length > 0,
      seconds: panel.seconds,
      shots: panel.shots.length,
    })
    return seconds === null ? {} : { voiceSeconds: seconds }
  }

  #brief(board: Storyboard, panel: StoryboardPanel, full: boolean) {
    const at = board.panels.indexOf(panel)
    const { status, changes } = panelDesign(panel, (shotAt) => shotNumber(at, shotAt))
    const left = uncoveredLines(panel)
    return {
      id: panel.id,
      number: at + 1,
      ...(panel.name ? { name: panel.name } : {}),
      version: panel.version,
      lines: panel.lines,
      ...(panel.seconds === null ? {} : { seconds: panel.seconds }),
      visual: panel.visual,
      notes: panel.notes,
      ...this.#design(status, changes.full),
      ...(panel.shots.length && left.length ? { uncoveredLines: left.map((line) => line.id) } : {}),
      shots: panel.shots.map((shot) => this.#shotBrief(board, panel, shot, full)),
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
      style: this.#layers(board, null, false),
      ...this.#engine(),
      panels: board.panels.map((panel) => {
        const { todo, gone } = this.#missing(panel)
        return {
          ...this.#brief(board, panel, false),
          ...(panel.style.styleIds.length || panel.style.notes ? { ownStyle: panel.style } : {}),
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
      const { id, what, ref, segment, doubt } = material
      const problem = this.#service.segmentProblemOf(material)
      return {
        id,
        what,
        ref: ref ? frameRefText({ ...ref, at: null }) : null,
        ...(ref ? { name: this.#service.resolve({ ...ref, at: null }, panel).label } : {}),
        ...(segment ? { segment: { ...segment, text: segmentText(segment) } } : {}),
        ...(problem ? { segmentProblem: problem } : {}),
        ...(doubt ? { doubt } : {}),
      }
    })
  }

  #panelView(board: Storyboard, panel: StoryboardPanel) {
    const { gone } = this.#missing(panel)
    const used = new Map<string, { ref: string; name: string }>()
    for (const shot of panel.shots)
      for (const ref of frameRefs(shot.html)) {
        const text = frameRefText(ref)
        used.set(text, { ref: text, name: this.#service.resolve(ref, panel).label })
      }
    const style = this.#layers(board, panel, true)
    return {
      ...this.#brief(board, panel, true),
      style,
      ...(style.length || board.style.noMain ? {} : { styleMissing: noStyle() }),
      ownStyle: panel.style,
      boardStyle: board.style,
      materials: this.#materials(panel),
      usedInKeyframes: [...used.values()],
      ...(gone.length ? { goneMaterials: gone } : {}),
    }
  }

  async #write(ops: Op[], extra: Record<string, string> = {}): Promise<CallToolResult> {
    await this.#service.learnStyles(styleIdsIn(ops))
    const before = new Set(this.#service.board.panels.map((panel) => panel.id))
    const result = this.#service.agentWrite(ops, this.#turn)
    if (!result.ok) return errorResult(result.error)
    const { board } = result
    if (board.panels.some((panel) => panel.materials.some((material) => material.segment)))
      await this.#service.refreshAssets()
    const firstAdded = board.panels.find((panel) => !before.has(panel.id))
    const touched = new Set(result.touched)
    const panels = board.panels
      .filter((panel) => touched.has(`panel:${panel.id}`) || panel.shots.some((shot) => touched.has(`shot:${shot.id}`)))
      .map((panel) => {
        const at = board.panels.indexOf(panel)
        const left = uncoveredLines(panel)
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
          shots: panel.shots.map((shot, index) => ({
            id: shot.id,
            number: shotNumber(at, index),
            version: shot.version,
            picture: this.#service.pictureOf(board, panel, shot),
            lines: shot.lines,
            hasKeyframe: shot.html !== '',
          })),
          ...(panel.shots.length && left.length
            ? { uncoveredLines: left.map((line) => line.id), uncoveredNote: uncovered() }
            : {}),
          ...this.#link(panel.id),
        }
      })
    const drawn = panels.length > 0 && ops.some(writesFrame)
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
        ...(drawn ? { next: drawnNext() } : extra),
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
      case TOOL.addShots:
        return panelNumber(args.panel)
      case TOOL.updateShot: {
        const found = typeof args.shot === 'string' ? this.#service.findShot(args.shot) : null
        return found ? titles.shotSubject(found.number) : null
      }
      case TOOL.look: {
        let numbers: string[]
        try {
          numbers = this.#lookTargets(ids(args, 'ids')).map((found) => found.number)
        } catch {
          return null
        }
        if (!numbers.length) return null
        const shown = numbers.slice(0, 2).join(listSeparator())
        return titles.shotSubject(numbers.length > 2 ? titles.andMore(shown, numbers.length) : shown)
      }
      default:
        return null
    }
  }

  #lookTargets(wanted: readonly string[]): FoundShot[] {
    const found: FoundShot[] = []
    for (const id of wanted) {
      const shot = this.#service.findShot(id)
      if (shot) found.push(shot)
      else for (const each of this.#panel(id).shots) found.push(this.#service.findShot(each.id) as FoundShot)
    }
    return [...new Map(found.map((item) => [item.shot.id, item])).values()]
  }

  async #look(wanted: readonly string[]): Promise<CallToolResult> {
    const targets = this.#lookTargets(wanted)
    if (targets.length === 0) return errorResult(say().k14)
    const shown = targets.slice(0, FRAMES_LIMIT)
    const content: CallToolResult['content'] = []
    for (const { panel, shot, number } of shown) {
      const missing = frameRefs(shot.html)
        .map((ref) => this.#service.resolve(ref, panel).missing)
        .filter((text) => text !== null)
      const head = say().k111(
        number,
        shot.id,
        missing.length ? say().k107(missing.join(say().k13)) : '',
        shot.transition || say().k12,
      )
      if (!shot.html) {
        content.push({ type: 'text', text: say().k11(head) })
        continue
      }
      const taken = await this.#service.snapshot(shot.id)
      if (!taken.ok) return errorResult(taken.error)
      content.push({ type: 'text', text: head })
      content.push({ type: 'image', data: taken.snapshot.data, mimeType: taken.snapshot.mimeType })
    }
    if (targets.length > shown.length)
      content.push({
        type: 'text',
        text: say().k106(
          targets
            .slice(FRAMES_LIMIT)
            .map((item) => item.shot.id)
            .join(say().k10),
        ),
      })
    content.push({ type: 'text', text: lookAgain() })
    return { content }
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
      ...this.#sinceYours(id, versions),
    })
  }

  #sinceYours(id: string, versions: ReturnType<Service['storedVersions']>) {
    const latest = versions.at(-1)
    if (!latest || latest.by === 'agent') return {}
    const yours = versions.findLast((item) => item.by === 'agent')
    if (!yours) return { sinceYours: { note: say().k5 } }
    const kind = this.#service.findShot(id) ? 'shot' : 'panel'
    const changes = fieldChanges(
      this.#service.board,
      kind,
      yours.content as Record<string, unknown>,
      latest.content as Record<string, unknown>,
    )
    return { sinceYours: { yours: yours.version, now: latest.version, changes } }
  }

  async #markBuilt(args: Args): Promise<CallToolResult> {
    const { project, problem } = this.#service.engine()
    if (!project) return errorResult(say().k4(problem))
    if (!Array.isArray(args.shots) || args.shots.length === 0) return errorResult(say().k3)
    const marks = (args.shots as Args[]).map((item) => ({
      id: str(item ?? {}, 'shot'),
      picture: str(item ?? {}, 'picture'),
    }))
    await this.#service.refreshStyles()
    const result = this.#service.markBuilt(marks, this.#turn)
    if (!result.ok) return errorResult(result.error)
    return textResult({ ok: true, note: say().k105(marks.map((mark) => mark.id).join(say().k2)) })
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

function writesFrame(op: Op) {
  const parts = [op, ...((op.shots as unknown[] | undefined) ?? [])]
  return parts.some((part) => part !== null && typeof part === 'object' && 'html' in part)
}

export function createMcpHandler(service: Service, version = '0.0.0', climbs: ClimbProposals | null = null) {
  return (request: Request): Promise<Response> =>
    withAgentLanguage(requestAgentLanguage(request.headers), () => handle(request))
  async function handle(request: Request): Promise<Response> {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
    const tools = new StoryboardTools(service, agentTurnOf(request.headers), climbs)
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
