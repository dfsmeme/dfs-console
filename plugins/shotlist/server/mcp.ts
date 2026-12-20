import {
  copyOf,
  createdMeta,
  ENGINE_NAMES,
  frameRefText,
  listSeparator,
  type Motion,
  motionSpan,
  openSeams,
  projectViewLink,
  SHOTLIST_PLUGIN_ID,
  SHOTLIST_SHOT_PARAM,
  type Shot,
  type ShotLineState,
  type ShotList,
  shotsInPanel,
  withSubject,
} from '@dfs/contracts'
import { withRemoteAdoption } from '@dfs/plugin-server/adopt'
import { agentCopy, requestAgentLanguage, withAgentLanguage } from '@dfs/plugin-server/agent-language'
import { type AgentTurn, agentTurnOf } from '@dfs/plugin-server/turns'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import {
  CallToolRequestSchema,
  type CallToolResult,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js'
import { UNTIMED_SHOT_SECONDS } from '../shared/animatic.ts'
import type { SeamRelay } from '../shared/api.ts'
import { mcpText } from './agent-text/mcp.ts'
import { fieldChanges } from './context-text.ts'
import { toolTitlesCopy } from './copy/tool-titles.ts'
import { frameRefs } from './frame-html.ts'
import { keyframeFormat, mcpInstructions } from './mcp-guide.ts'
import type { Op } from './ops.ts'
import { keptThrough } from './relay.ts'
import type { Service } from './service.ts'

const say = () => agentCopy(mcpText)

export const TOOL = {
  getShotList: 'get_shot_list',
  getShots: 'get_shots',
  addShots: 'add_shots',
  updateShot: 'update_shot',
  arrange: 'arrange',
  addMotions: 'add_motions',
  updateMotion: 'update_motion',
  look: 'look_at_keyframes',
  history: 'history',
  revert: 'revert',
} as const

const FRAMES_LIMIT = 8
const READ_LIMIT = 20
const ARRANGE_ACTIONS = ['move', 'remove'] as const

function schemas() {
  const TEXT = { type: 'string' } as const
  const IDS = { type: 'array', items: TEXT } as const
  const VERSION = { type: 'integer', description: say().version } as const
  const SHOT_FIELDS = {
    lines: { type: 'array', items: TEXT, description: say().lines },
    startText: { type: ['string', 'null'], description: say().startText },
    panelId: { type: ['string', 'null'], description: say().panelId },
    seconds: { type: ['number', 'null'], description: say().seconds },
    html: { type: 'string', description: say().html },
  } as const
  const MOTION_FIELDS = {
    from: { type: 'string', description: say().from },
    to: { type: 'string', description: say().to },
    text: { type: 'string', description: say().motionText },
    effect: { type: ['string', 'null'], description: say().effect },
  } as const
  return { TEXT, IDS, VERSION, SHOT_FIELDS, MOTION_FIELDS }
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

export function toolsFor(): Tool[] {
  const { TEXT, IDS, VERSION, SHOT_FIELDS, MOTION_FIELDS } = schemas()
  const titles = copyOf(toolTitlesCopy)
  const shot = {
    type: 'object',
    properties: { id: { type: 'string', description: say().shotId }, ...SHOT_FIELDS },
    additionalProperties: false,
  }
  const motion = {
    type: 'object',
    properties: { id: { type: 'string', description: say().motionId }, ...MOTION_FIELDS },
    required: ['from', 'to', 'text'],
    additionalProperties: false,
  }
  return [
    tool(TOOL.getShotList, titles.readShotList, say().getShotList, {}, [], { readOnly: true }),
    tool(
      TOOL.getShots,
      titles.readShots,
      say().getShots(READ_LIMIT),
      { ids: { ...IDS, description: say().ids } },
      ['ids'],
      { readOnly: true },
    ),
    tool(
      TOOL.addShots,
      titles.addShots,
      say().addShots(keyframeFormat()),
      { shots: { type: 'array', items: shot }, after: { type: ['string', 'null'], description: say().after } },
      ['shots'],
    ),
    tool(
      TOOL.updateShot,
      titles.editShot,
      say().updateShot,
      {
        shot: TEXT,
        version: VERSION,
        ...SHOT_FIELDS,
        also: {
          type: 'array',
          description: say().also,
          items: {
            type: 'object',
            properties: {
              shot: TEXT,
              version: VERSION,
              lines: SHOT_FIELDS.lines,
              startText: SHOT_FIELDS.startText,
              panelId: SHOT_FIELDS.panelId,
            },
            required: ['shot', 'version'],
            additionalProperties: false,
          },
        },
      },
      ['shot', 'version'],
    ),
    tool(
      TOOL.arrange,
      titles.arrange,
      say().arrange,
      {
        action: { type: 'string', enum: [...ARRANGE_ACTIONS] },
        id: { type: 'string', description: say().arrangeId },
        ids: { ...IDS, description: say().removeIds },
        version: VERSION,
        after: { type: ['string', 'null'], description: say().after },
      },
      ['action'],
      { destructive: true },
    ),
    tool(TOOL.addMotions, titles.addMotions, say().addMotions, { motions: { type: 'array', items: motion } }, [
      'motions',
    ]),
    tool(
      TOOL.updateMotion,
      titles.editMotion,
      say().updateMotion,
      { motion: TEXT, version: VERSION, ...MOTION_FIELDS },
      ['motion', 'version'],
    ),
    tool(
      TOOL.look,
      titles.viewKeyframes,
      say().look(FRAMES_LIMIT),
      { ids: { ...IDS, description: say().ids } },
      ['ids'],
      { readOnly: true },
    ),
    tool(
      TOOL.history,
      titles.viewHistory,
      say().history,
      { id: { type: 'string', description: say().historyId }, version: { type: 'integer' } },
      ['id'],
      { readOnly: true },
    ),
    tool(
      TOOL.revert,
      titles.revertVersion,
      say().revert,
      {
        id: { type: 'string', description: say().historyId },
        to: { type: 'integer', description: say().revertTo },
        version: VERSION,
      },
      ['id', 'to', 'version'],
    ),
  ]
}

type Args = Record<string, unknown>

function textResult(value: unknown, meta: Record<string, unknown> | null = null): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], ...(meta ? { _meta: meta } : {}) }
}

function errorResult(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

class ToolError extends Error {}

function str(args: Args, field: string): string {
  const value = args[field]
  if (typeof value !== 'string' || !value) throw new ToolError(say().needField(field))
  return value
}

function int(args: Args, field: string): number {
  const value = args[field]
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new ToolError(say().needInt(field))
  return value
}

function only(args: Args, fields: readonly string[]) {
  return Object.fromEntries(fields.filter((field) => args[field] !== undefined).map((field) => [field, args[field]]))
}

function ids(args: Args, field: string): string[] {
  const value = args[field]
  if (!Array.isArray(value) || value.length === 0) throw new ToolError(say().needIds(field))
  return value.map(String)
}

function writesFrame(op: Op) {
  const parts = [op, ...((op.shots as unknown[] | undefined) ?? [])]
  return parts.some((part) => part !== null && typeof part === 'object' && 'html' in part)
}

export class ShotListTools {
  readonly #service: Service
  readonly #turn: AgentTurn | null

  constructor(service: Service, turn: AgentTurn | null) {
    this.#service = service
    this.#turn = turn
  }

  async call(name: string, raw: unknown): Promise<CallToolResult> {
    const args = raw && typeof raw === 'object' ? (raw as Args) : {}
    try {
      const subject = this.#subject(name, args)
      return withSubject(await this.#run(name, args), subject)
    } catch (error) {
      if (error instanceof ToolError) return errorResult(error.message)
      throw error
    }
  }

  async #run(name: string, args: Args): Promise<CallToolResult> {
    const { SHOT_FIELDS, MOTION_FIELDS } = schemas()
    switch (name) {
      case TOOL.getShotList:
        await this.#service.refreshStoryboard()
        await this.#service.refreshEffects()
        return textResult(this.#shotList())
      case TOOL.getShots:
        await this.#service.refreshStoryboard()
        return this.#getShots(ids(args, 'ids'))
      case TOOL.addShots: {
        if (!Array.isArray(args.shots) || args.shots.length === 0) return errorResult(say().needShots)
        const shots = (args.shots as Args[]).map((shot) => only(shot ?? {}, ['id', ...Object.keys(SHOT_FIELDS)]))
        return this.#write([{ op: 'add_shots', shots, ...only(args, ['after']) }])
      }
      case TOOL.updateShot: {
        const shot = this.#shot(str(args, 'shot'))
        const fields = only(args, Object.keys(SHOT_FIELDS))
        if (
          args.also !== undefined &&
          (!Array.isArray(args.also) ||
            args.also.some((item) => !item || typeof item !== 'object' || Array.isArray(item)))
        )
          throw new ToolError(say().also)
        const others = (args.also as Args[] | undefined) ?? []
        const seen = new Set([shot.id])
        const ops = others.map((item) => {
          const id = this.#shot(str(item, 'shot')).id
          if (seen.has(id)) throw new ToolError(say().duplicate(id))
          seen.add(id)
          return {
            op: 'update_shot',
            id,
            version: int(item, 'version'),
            ...only(item, ['lines', 'startText', 'panelId']),
          }
        })
        return this.#write([{ op: 'update_shot', id: shot.id, version: int(args, 'version'), ...fields }, ...ops])
      }
      case TOOL.arrange:
        return this.#arrange(args)
      case TOOL.addMotions: {
        if (!Array.isArray(args.motions) || args.motions.length === 0) return errorResult(say().needMotions)
        const motions = (args.motions as Args[]).map((motion) =>
          only(motion ?? {}, ['id', ...Object.keys(MOTION_FIELDS)]),
        )
        return this.#write([{ op: 'add_motions', motions }])
      }
      case TOOL.updateMotion: {
        const id = str(args, 'motion')
        if (!this.#service.findMotion(id)) return errorResult(say().noTarget(id))
        const fields = only(args, Object.keys(MOTION_FIELDS))
        return this.#write([{ op: 'update_motion', id, version: int(args, 'version'), ...fields }])
      }
      case TOOL.look:
        await this.#service.refreshStoryboard()
        return this.#look(ids(args, 'ids'))
      case TOOL.history:
        return this.#history(args)
      case TOOL.revert: {
        const op = this.#service.revertOp(str(args, 'id'), int(args, 'to'), int(args, 'version'))
        if (typeof op === 'string') return errorResult(op)
        return this.#write([op])
      }
      default:
        return errorResult(say().noTool(name))
    }
  }

  #shot(id: string): Shot {
    const shot = this.#service.findShot(id)
    if (!shot) throw new ToolError(say().noShot(id))
    return shot
  }

  #arrange(args: Args) {
    const action = String(args.action)
    if (!(ARRANGE_ACTIONS as readonly string[]).includes(action))
      return errorResult(say().badAction(ARRANGE_ACTIONS.join(say().separator)))
    if (action === 'remove' && args.ids !== undefined) return this.#removeMany(ids(args, 'ids'))
    const id = str(args, 'id')
    const isMotion = this.#service.findMotion(id) !== null
    if (!isMotion) this.#shot(id)
    if (action === 'remove')
      return this.#write([{ op: isMotion ? 'remove_motion' : 'remove_shot', id, ...only(args, ['version']) }])
    if (isMotion) return errorResult(say().moveMotion)
    return this.#write([{ op: 'move_shot', id, ...only(args, ['after']) }])
  }

  #removeMany(wanted: readonly string[]) {
    const unique = [...new Set(wanted)]
    const motions = unique.filter((id) => this.#service.findMotion(id))
    const shots = unique.filter((id) => !motions.includes(id))
    const missing = shots.find((id) => !this.#service.findShot(id))
    if (missing) return errorResult(say().noItem(missing))
    return this.#write([
      ...motions.map((id) => ({ op: 'remove_motion', id })),
      ...shots.map((id) => ({ op: 'remove_shot', id })),
    ])
  }

  #link(shotId: string | null) {
    const { projectId } = this.#service
    if (!projectId) return {}
    const params: Record<string, string> = shotId ? { [SHOTLIST_SHOT_PARAM]: shotId } : {}
    return { link: projectViewLink(projectId, { window: SHOTLIST_PLUGIN_ID, params }) }
  }

  #engine() {
    const { project, problem } = this.#service.engine()
    return project
      ? { engine: { engine: project.engine, engineName: ENGINE_NAMES[project.engine], dir: project.dir } }
      : { engine: { problem: say().noEngine(problem ?? '') } }
  }

  #panelNumbers() {
    const { brief } = this.#service.storyboardView()
    return new Map((brief?.panels ?? []).map((panel, at) => [panel.id, at + 1]))
  }

  #panelsText(panels: readonly string[], numbers: ReadonlyMap<string, number>) {
    const found = panels.map((id) => numbers.get(id) ?? id)
    return found.length ? say().panels(found.join(say().separator)) : null
  }

  #lineProblem(state: ShotLineState | undefined) {
    if (!state) return {}
    const notes = [...(state.lost.length ? [say().lost] : []), ...(state.broken ? [say()[state.broken]] : [])]
    return { lineProblem: notes.join(say().separator), ...(state.lost.length ? { lostLines: state.lost } : {}) }
  }

  #span(list: ShotList, motion: Pick<Motion, 'from' | 'to'>) {
    const span = motionSpan(list.shots, motion)
    return span ? say().span(span.from + 1, span.to + 1) : null
  }

  #kept(list: ShotList, motion: Motion) {
    const span = motionSpan(list.shots, motion)
    if (!span || span.to - span.from < 2) return {}
    const shots = list.shots.slice(span.from, span.to + 1)
    const run = keptThrough(shots.map((shot) => this.#service.relaySide(shot.id, list)))
    if (!run.measured) return { keptThrough: say().keptUnknown }
    const breaks = run.breaksAfter === null ? null : span.from + run.breaksAfter + 1
    return {
      keptThrough: run.kept.length ? run.kept : say().keptNone,
      ...(breaks === null ? {} : { breaksAt: say().seam(breaks, breaks + 1) }),
    }
  }

  #motionView(list: ShotList, motion: Motion) {
    const effect = motion.effect ? this.#service.effect(motion.effect) : null
    return {
      id: motion.id,
      version: motion.version,
      from: motion.from,
      to: motion.to,
      shots: this.#span(list, motion) ?? say().motionProblems,
      text: motion.text,
      ...this.#kept(list, motion),
      ...(effect
        ? {
            effect: {
              id: effect.id,
              ...(effect.name ? { name: effect.name } : {}),
              note: effect.missing ? say().effectGone : say().effectRead,
            },
          }
        : {}),
    }
  }

  #checks(list: ShotList) {
    const { check } = this.#service.placement()
    const numberOf = new Map(list.shots.map((shot, at) => [shot.id, at + 1]))
    const seams = openSeams(list)
    const broken = list.motions.filter((motion) => !motionSpan(list.shots, motion))
    const problems = check ? [...check.shots.keys()] : []
    return {
      ...(seams.length
        ? {
            openSeams: seams.map((seam) => ({
              after: seam.after,
              before: seam.before,
              where: say().seam(numberOf.get(seam.after) ?? '', numberOf.get(seam.before) ?? ''),
            })),
            openSeamsNote: say().openSeams,
          }
        : {}),
      ...(check?.emptyPanels.length ? { emptyPanels: check.emptyPanels, emptyPanelsNote: say().emptyPanels } : {}),
      ...(check?.uncovered.length
        ? { uncoveredLines: check.uncovered.map((line) => line.id), uncoveredNote: say().uncovered }
        : {}),
      ...(problems.length ? { lineProblemShots: problems, lineProblemNote: say().lineProblems } : {}),
      ...(broken.length ? { brokenMotions: broken.map((motion) => motion.id), brokenNote: say().motionProblems } : {}),
    }
  }

  #shotList() {
    const list = this.#service.list
    const { brief, problem } = this.#service.storyboardView()
    const numbers = this.#panelNumbers()
    const { check, byId } = this.#service.placement()
    const { width, height } = this.#service.board
    return {
      version: list.version,
      size: { width, height },
      ...this.#engine(),
      ...(problem !== null ? { storyboard: say().storyboardProblem(problem) } : {}),
      panels: (brief?.panels ?? []).map((panel, at) => ({
        id: panel.id,
        number: at + 1,
        ...(panel.name ? { name: panel.name } : {}),
        visual: panel.visual,
      })),
      script: (brief?.panels ?? []).flatMap((panel) =>
        panel.lines.map((line) => ({
          id: line.id,
          text: line.text,
          panel: numbers.get(panel.id) ?? panel.id,
          ...(line.take ? { take: line.take } : {}),
        })),
      ),
      shots: list.shots.map((shot, at) => {
        const seconds = byId.get(shot.id)?.voiceSeconds ?? null
        return {
          id: shot.id,
          number: at + 1,
          version: shot.version,
          lines: shot.lines,
          startText: shot.startText,
          panelId: shot.panelId,
          ...(byId.get(shot.id)?.estimated ? { estimated: true } : {}),
          ...(shot.lines.length ? {} : { seconds: shot.seconds }),
          ...(shot.lines.length && seconds !== null ? { voiceSeconds: seconds } : {}),
          ...(() => {
            const panels = this.#panelsText(byId.get(shot.id)?.panels ?? [], numbers)
            return panels ? { panels } : {}
          })(),
          hasKeyframe: shot.html !== '',
          ...this.#lineProblem(check?.shots.get(shot.id)),
        }
      }),
      motions: list.motions.map((motion) => this.#motionView(list, motion)),
      ...this.#relays(list),
      ...this.#checks(list),
      ...this.#unsized(list),
      ...this.#link(null),
    }
  }

  #relayText(relay: SeamRelay) {
    const text = {
      linked: () => say().linked(relay.names.join(say().separator)),
      unrelayed: () => say().relayUnrelayed,
      apart: () => say().relayApart,
      unmeasured: () => say().relayUnmeasured,
      noFrame: () => say().relayNoFrame,
    } satisfies Record<SeamRelay['kind'], () => string>
    return text[relay.kind]()
  }

  #relays(list: ShotList) {
    const problem = this.#service.relayProblem
    if (problem) return { relayNote: say().noRelay(problem) }
    const numberOf = new Map(list.shots.map((shot, at) => [shot.id, at + 1]))
    const relays = this.#service.relays(list)
    const where = (seam: { after: string; before: string }) =>
      say().seam(numberOf.get(seam.after) ?? '', numberOf.get(seam.before) ?? '')
    const unrelayed = relays.filter((seam) => seam.relay.kind === 'unrelayed')
    return {
      seams: relays.map((seam) => ({
        where: where(seam),
        after: seam.after,
        before: seam.before,
        relay: this.#relayText(seam.relay),
      })),
      ...(unrelayed.length
        ? {
            unrelayedSeams: unrelayed.map((seam) => ({ where: where(seam), motions: seam.motions })),
            unrelayedNote: say().unrelayedSeams,
          }
        : {}),
      ...(relays.some((seam) => seam.relay.kind === 'unmeasured') ? { unmeasuredNote: say().unmeasuredNote } : {}),
    }
  }

  #unsized(list: ShotList) {
    const shots = list.shots.filter((shot) => !shot.lines.length && shot.seconds === null).map((shot) => shot.id)
    return shots.length ? { noSecondsShots: shots, noSecondsNote: say().noSeconds(UNTIMED_SHOT_SECONDS) } : {}
  }

  #targets(wanted: readonly string[]): Shot[] {
    const list = this.#service.list
    const { shots } = this.#service.placement()
    const found: Shot[] = []
    for (const id of wanted) {
      const shot = this.#service.findShot(id)
      if (shot) {
        found.push(shot)
        continue
      }
      const ids = new Set(shotsInPanel(shots, id).map((shot) => shot.id))
      const inPanel = list.shots.filter((shot) => ids.has(shot.id))
      if (!inPanel.length) {
        if (this.#panelNumbers().has(id)) throw new ToolError(say().noShotsIn(id))
        throw new ToolError(say().noTarget(id))
      }
      found.push(...inPanel)
    }
    return [...new Map(found.map((shot) => [shot.id, shot])).values()]
  }

  #missing(shot: Shot) {
    return [
      ...new Set(
        frameRefs(shot.html).flatMap((ref) => {
          const { missing } = this.#service.resolve(ref)
          return missing ? [say().missingItem(frameRefText(ref), missing)] : []
        }),
      ),
    ]
  }

  #getShots(wanted: readonly string[]) {
    const { brief } = this.#service.storyboardView()
    const list = this.#service.list
    const numbers = this.#panelNumbers()
    const { check, byId } = this.#service.placement()
    const targets = this.#targets(wanted)
    const shown = targets.slice(0, READ_LIMIT)
    const { width, height } = this.#service.board
    return textResult({
      size: { width, height },
      shots: shown.map((shot) => {
        const used = new Map<string, { ref: string; name: string }>()
        for (const ref of frameRefs(shot.html)) {
          const text = frameRefText(ref)
          used.set(text, { ref: text, name: this.#service.resolve(ref).label })
        }
        const missing = this.#missing(shot)
        const panels = this.#panelsText(byId.get(shot.id)?.panels ?? [], numbers)
        const seconds = byId.get(shot.id)?.voiceSeconds ?? null
        return {
          id: shot.id,
          number: (this.#service.shotNumber(shot.id) ?? 0) as number,
          version: shot.version,
          lines: shot.lines,
          startText: shot.startText,
          panelId: shot.panelId,
          ...(byId.get(shot.id)?.estimated ? { estimated: true } : {}),
          voiceover: byId.get(shot.id)?.fragments.join('') ?? '',
          ...(shot.lines.length ? (seconds !== null ? { voiceSeconds: seconds } : {}) : { seconds: shot.seconds }),
          ...(panels ? { panels } : {}),
          ...this.#lineProblem(check?.shots.get(shot.id)),
          motions: list.motions
            .filter((motion) => {
              const span = motionSpan(list.shots, motion)
              const at = list.shots.indexOf(shot)
              return span !== null && span.from <= at && span.to >= at
            })
            .map((motion) => this.#motionView(list, motion)),
          html: shot.html,
          usedInKeyframe: [...used.values()],
          ...(missing.length ? { missingMaterials: missing } : {}),
          ...this.#link(shot.id),
        }
      }),
      materials: (brief?.panels ?? []).flatMap((panel) =>
        panel.materials.map((material) => ({
          id: material.id,
          what: material.what,
          panel: numbers.get(panel.id),
          ...(material.ref ? { ref: frameRefText({ ...material.ref, at: null }) } : { notYet: true }),
        })),
      ),
      ...(targets.length > READ_LIMIT
        ? {
            more: say().more(
              targets
                .slice(READ_LIMIT)
                .map((shot) => shot.id)
                .join(say().separator),
            ),
          }
        : {}),
    })
  }

  async #write(ops: Op[]): Promise<CallToolResult> {
    const adopted = await this.#service.adopt(ops, this.#turn?.threadId ?? null)
    if (!adopted.ok) return errorResult(adopted.error)
    const before = new Set(this.#service.list.shots.map((shot) => shot.id))
    const result = await this.#service.agentWrite(ops, this.#turn)
    if (!result.ok) return errorResult(result.error)
    const { list } = result
    const { byId } = this.#service.placement()
    const numbers = this.#panelNumbers()
    const firstAdded = list.shots.find((shot) => !before.has(shot.id))
    const touched = new Set(result.touched)
    const shots = list.shots.flatMap((shot, at) =>
      touched.has(`shot:${shot.id}`)
        ? [
            {
              id: shot.id,
              number: at + 1,
              version: shot.version,
              lines: shot.lines,
              startText: shot.startText,
              panelId: shot.panelId,
              ...(byId.get(shot.id)?.estimated ? { estimated: true } : {}),
              ...(() => {
                const panels = this.#panelsText(byId.get(shot.id)?.panels ?? [], numbers)
                return panels ? { panels } : {}
              })(),
              hasKeyframe: shot.html !== '',
              ...this.#link(shot.id),
            },
          ]
        : [],
    )
    const motions = list.motions
      .filter((motion) => touched.has(`motion:${motion.id}`))
      .map((motion) => ({
        id: motion.id,
        version: motion.version,
        shots: this.#span(list, motion) ?? say().motionProblems,
      }))
    const drawn = shots.length > 0 && ops.some(writesFrame)
    const created = firstAdded
      ? createdMeta([{ window: SHOTLIST_PLUGIN_ID, params: { [SHOTLIST_SHOT_PARAM]: firstAdded.id } }])
      : null
    return textResult(
      {
        ok: true,
        version: list.version,
        ...(result.touched.length ? {} : { note: say().noChange }),
        ...(shots.length ? { shots } : {}),
        ...(motions.length ? { motions } : {}),
        ...(result.removed.length ? { removed: result.removed } : {}),
        ...this.#checks(list),
        ...(drawn ? { next: say().drawnNext } : {}),
      },
      created,
    )
  }

  #subject(name: string, args: Args) {
    const titles = copyOf(toolTitlesCopy)
    switch (name) {
      case TOOL.updateShot: {
        const number = typeof args.shot === 'string' ? this.#service.shotNumber(args.shot) : null
        return number ? titles.shotSubject(String(number)) : null
      }
      case TOOL.updateMotion:
        return typeof args.motion === 'string' && this.#service.findMotion(args.motion)
          ? titles.motionSubject(args.motion)
          : null
      case TOOL.look:
      case TOOL.getShots: {
        let numbers: string[]
        try {
          numbers = this.#targets(ids(args, 'ids')).map((shot) => String(this.#service.shotNumber(shot.id)))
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

  async #look(wanted: readonly string[]): Promise<CallToolResult> {
    const targets = this.#targets(wanted)
    const { byId } = this.#service.placement()
    const shown = targets.slice(0, FRAMES_LIMIT)
    const content: CallToolResult['content'] = []
    for (const shot of shown) {
      const missing = this.#missing(shot)
      const voiceover = shot.lines.length
        ? (byId.get(shot.id)?.fragments.join('') ?? '')
        : say().silent(shot.seconds ?? '')
      const head = say().lookHead(
        this.#service.shotNumber(shot.id) ?? '',
        shot.id,
        voiceover,
        missing.length ? say().lookMissing(missing.join(say().separator)) : '',
      )
      if (!shot.html) {
        content.push({ type: 'text', text: say().noFrame(head) })
        continue
      }
      const taken = await this.#service.snapshot(shot.id)
      if (!taken.ok) return errorResult(taken.error)
      const { rendered } = taken.snapshot
      const whole = rendered && !taken.waiting.length
      content.push({ type: 'text', text: whole ? head : say().notLoaded(head, taken.waiting.join(listSeparator())) })
      content.push({ type: 'image', data: taken.snapshot.data, mimeType: taken.snapshot.mimeType })
    }
    const relay = this.#lookRelay(shown)
    if (relay) content.push({ type: 'text', text: relay })
    if (targets.length > shown.length)
      content.push({
        type: 'text',
        text: say().moreLook(
          targets
            .slice(FRAMES_LIMIT)
            .map((shot) => shot.id)
            .join(say().separator),
        ),
      })
    content.push({ type: 'text', text: say().lookAgain })
    return { content }
  }

  #lookRelay(shown: readonly Shot[]) {
    const list = this.#service.list
    const ids = new Set(shown.map((shot) => shot.id))
    const problem = this.#service.relayProblem
    const numberOf = new Map(list.shots.map((shot, at) => [shot.id, at + 1]))
    const lines = this.#service
      .relays(list)
      .filter((seam) => ids.has(seam.after) && ids.has(seam.before))
      .map(
        (seam) =>
          `${say().seam(numberOf.get(seam.after) ?? '', numberOf.get(seam.before) ?? '')}${say().colon}${this.#relayText(seam.relay)}`,
      )
    if (!lines.length) return null
    return problem ? say().noRelay(problem) : `${say().relayHead}\n${lines.join('\n')}`
  }

  #history(args: Args): CallToolResult {
    const id = str(args, 'id')
    const versions = this.#service.storedVersions(id)
    if (versions.length === 0) return errorResult(say().noHistory(id))
    if (args.version !== undefined) {
      const found = versions.find((item) => item.version === args.version)
      return found ? textResult(found) : errorResult(say().noVersion(id, String(args.version)))
    }
    return textResult({
      id,
      versions: versions.map(({ version, by, at }) => ({
        version,
        by: by === 'owner' ? say().owner : say().agent,
        at: new Date(at).toISOString(),
      })),
      ...this.#sinceYours(versions),
    })
  }

  #sinceYours(versions: ReturnType<Service['storedVersions']>) {
    const latest = versions.at(-1)
    if (!latest || latest.by === 'agent') return {}
    const yours = versions.findLast((item) => item.by === 'agent')
    if (!yours) return { sinceYours: { note: say().neverYours } }
    const changes = fieldChanges(
      this.#service.list,
      this.#service.names,
      yours.content as Record<string, unknown>,
      latest.content as Record<string, unknown>,
    )
    return { sinceYours: { yours: yours.version, now: latest.version, changes } }
  }
}

export function createMcpHandler(service: Service, version = '0.0.0') {
  return (request: Request): Promise<Response> =>
    withAgentLanguage(requestAgentLanguage(request.headers), () =>
      withRemoteAdoption(request.headers, () => handle(request)),
    )
  async function handle(request: Request): Promise<Response> {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
    const tools = new ShotListTools(service, agentTurnOf(request.headers))
    const server = new Server(
      { name: 'dfs-shotlist', title: say().serverTitle, version },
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
