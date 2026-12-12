import { readFile } from 'node:fs/promises'
import {
  cardMeta,
  copyOf,
  localized,
  pageViewLink,
  STYLE_TIERS,
  STYLES_PLUGIN_ID,
  type StyleTier,
} from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import {
  CAPTION_LIMIT,
  EXAMPLE_BYTES_LIMIT,
  MATERIAL_EXAMPLE_KEPT,
  PROPOSAL_BATCH_LIMIT,
  PROPOSAL_CARD_PARAM,
  PROPOSAL_CONFLICT_LIMIT,
  PROPOSAL_KINDS,
  PROPOSAL_REASON_LIMIT,
  PROPOSAL_SOURCE_LABEL_LIMIT,
  PROPOSAL_SOURCES_LIMIT,
  PROPOSAL_STATUSES,
  PROPOSAL_TEXT_LIMIT,
  type ProposalConflict,
  type ProposalKind,
  type ProposalSource,
  type ProposalStatus,
  SOURCE_KINDS,
  type SourceKind,
  type StyleDetail,
  type StyleProposal,
} from '../shared/api.ts'
import { isExampleKind, PROPOSAL_KIND_NAMES, PROPOSAL_STATUS_NAMES, shownText } from '../shared/proposals.ts'
import { proposalToolsText } from './agent-text/proposal-tools.ts'
import { toolTitlesCopy } from './copy/tool-titles.ts'
import { exampleKindOf, kindByName } from './files.ts'
import type { Library } from './library.ts'
import type { Media } from './media.ts'
import type { Origins } from './origins.ts'
import { projectFile } from './project-files.ts'
import type { NewProposal, ProposalFile } from './proposals.ts'

const say = () => agentCopy(proposalToolsText)

export const PROPOSE_STYLE_CHANGES = 'propose_style_changes'
export const LIST_STYLE_PROPOSALS = 'list_style_proposals'
export const SOURCE_LINK_LIMIT = 2000

const WRITES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }

export interface ProposalDeps {
  library: Library
  media: Pick<Media, 'stillOfFile'>
  projects: { dirOf: (projectId: string) => Promise<string> }
  origins: Origins | null
}

export interface ProposalContext {
  projectId: string | null
  threadId: string | null
  turnId: string | null
}

interface ExampleSpec {
  shot: string | null
  version: number | null
  file: string | null
  at: number
}

interface ParsedItem {
  item: Omit<NewProposal, 'example'>
  example: ExampleSpec | null
}

export function proposalTools(): Tool[] {
  const object = (properties: Record<string, object>, required: string[] = []) => ({
    type: 'object' as const,
    properties,
    required,
    additionalProperties: false,
  })
  return [
    {
      name: PROPOSE_STYLE_CHANGES,
      title: copyOf(toolTitlesCopy).proposeStyleFix,
      description: say().k52(PROPOSAL_BATCH_LIMIT),
      inputSchema: object(
        {
          id: { type: 'string', description: say().k51 },
          items: {
            type: 'array',
            minItems: 1,
            maxItems: PROPOSAL_BATCH_LIMIT,
            items: object(
              {
                kind: { type: 'string', enum: [...PROPOSAL_KINDS] },
                section: { type: 'string', description: say().k50 },
                text: { type: 'string', maxLength: PROPOSAL_TEXT_LIMIT },
                find: { type: 'string', description: say().k49 },
                tier: { type: 'string', enum: [...STYLE_TIERS], description: say().tier },
                reason: { type: 'string', maxLength: PROPOSAL_REASON_LIMIT, description: say().k48 },
                sources: {
                  type: 'array',
                  minItems: 1,
                  maxItems: PROPOSAL_SOURCES_LIMIT,
                  description: say().k47,
                  items: object(
                    {
                      kind: {
                        type: 'string',
                        enum: [...SOURCE_KINDS],
                        description: say().k46,
                      },
                      label: {
                        type: 'string',
                        maxLength: PROPOSAL_SOURCE_LABEL_LIMIT,
                        description: say().k45,
                      },
                      link: {
                        type: 'string',
                        description: say().k44,
                      },
                    },
                    ['kind', 'label'],
                  ),
                },
                conflict: object(
                  {
                    chapter: { type: 'string', description: say().k43 },
                    says: { type: 'string', description: say().k42 },
                  },
                  ['chapter', 'says'],
                ),
                example: object({
                  shot: { type: 'string', description: say().k41 },
                  version: { type: 'integer', minimum: 1, description: say().k40 },
                  file: { type: 'string', description: say().k39 },
                  at: { type: 'number', minimum: 0, description: say().k38 },
                }),
              },
              ['kind', 'section', 'text', 'reason', 'sources'],
            ),
          },
        },
        ['id', 'items'],
      ),
      annotations: { title: copyOf(toolTitlesCopy).proposeStyleFix, ...WRITES },
    },
    {
      name: LIST_STYLE_PROPOSALS,
      title: copyOf(toolTitlesCopy).listStyleProposals,
      description: say().k37,
      inputSchema: object({
        id: { type: 'string', description: say().k36 },
        status: { type: 'string', enum: [...PROPOSAL_STATUSES] },
      }),
      annotations: { title: copyOf(toolTitlesCopy).listStyleProposals, ...READ_ONLY },
    },
  ]
}

function errorResult(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

function json(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] }
}

function str(value: unknown) {
  return typeof value === 'string' ? value : ''
}

export function isConsoleLink(link: string) {
  return link.startsWith('/') && !link.startsWith('//') && !link.includes('\\') && link.length <= SOURCE_LINK_LIMIT
}

function sourcesOf(raw: unknown, at: number): ProposalSource[] | string {
  if (!Array.isArray(raw) || !raw.length) return say().k35(at)
  if (raw.length > PROPOSAL_SOURCES_LIMIT) return say().k34(at, PROPOSAL_SOURCES_LIMIT)
  const sources: ProposalSource[] = []
  for (const item of raw as Record<string, unknown>[]) {
    const kind = str(item?.kind) as SourceKind
    const label = str(item?.label).trim()
    const link = str(item?.link).trim()
    if (!SOURCE_KINDS.includes(kind)) return say().k33(at, String(item?.kind))
    if (!label || label.length > PROPOSAL_SOURCE_LABEL_LIMIT) return say().k32(at, PROPOSAL_SOURCE_LABEL_LIMIT)
    if (link && !isConsoleLink(link)) return say().k31(at)
    sources.push({ kind, label, link: link || null })
  }
  return sources
}

function conflictOf(raw: unknown, at: number): ProposalConflict | null | string {
  if (raw === undefined || raw === null) return null
  const fields = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const chapter = str(fields.chapter).trim()
  const says = str(fields.says).trim()
  if (!chapter || !says) return say().k30(at)
  if (chapter.length + says.length > PROPOSAL_CONFLICT_LIMIT) return say().k29(at, PROPOSAL_CONFLICT_LIMIT)
  return { chapter, says }
}

function exampleOf(raw: unknown, at: number): ExampleSpec | string {
  const fields = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const shot = str(fields.shot).trim() || null
  const file = str(fields.file).trim().replace(/^\.\//, '') || null
  if (!shot === !file) return say().k28(at)
  const version = Number.isInteger(fields.version) && (fields.version as number) > 0 ? (fields.version as number) : null
  const seconds = typeof fields.at === 'number' && Number.isFinite(fields.at) && fields.at >= 0 ? fields.at : 0
  return { shot, version, file, at: seconds }
}

export function parseItems(raw: unknown, sections: ReadonlySet<string>): ParsedItem[] | string {
  if (!Array.isArray(raw) || !raw.length) return say().k27
  if (raw.length > PROPOSAL_BATCH_LIMIT) return say().k26(PROPOSAL_BATCH_LIMIT)
  const parsed: ParsedItem[] = []
  for (const [index, value] of raw.entries()) {
    const at = index + 1
    const fields = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
    const kind = str(fields.kind) as ProposalKind
    if (!PROPOSAL_KINDS.includes(kind)) return say().k25(at, String(fields.kind))
    const section = str(fields.section).trim()
    if (!sections.has(section)) return say().k56(at, section, [...sections].join(say().k24))
    const text = str(fields.text).trim()
    const example = isExampleKind(kind)
    const find = (example ? str(fields.find).trim() : str(fields.find)) || null
    if (example && text.length > CAPTION_LIMIT) return say().k23(at, CAPTION_LIMIT)
    if (!text && !find) return example ? say().k22(at) : say().k21(at)
    if (text.length > PROPOSAL_TEXT_LIMIT) return say().k20(at, PROPOSAL_TEXT_LIMIT)
    const reason = str(fields.reason).trim()
    if (!reason || reason.length > PROPOSAL_REASON_LIMIT) return say().k19(at, PROPOSAL_REASON_LIMIT)
    const sources = sourcesOf(fields.sources, at)
    if (typeof sources === 'string') return sources
    const conflict = conflictOf(fields.conflict, at)
    if (typeof conflict === 'string') return conflict
    let spec: ExampleSpec | null = null
    if (example && find) {
      if (fields.example !== undefined) return say().k18(at)
    } else if (example) {
      const found = exampleOf(fields.example, at)
      if (typeof found === 'string') return found
      spec = found
    } else if (fields.example !== undefined) return say().k17(at, kind)
    const given = str(fields.tier)
    if (given && (example || !(STYLE_TIERS as readonly string[]).includes(given))) return say().badTier(at)
    const tier = example ? null : given ? (given as StyleTier) : kind === 'check' ? 'must' : 'prefer'
    parsed.push({ item: { kind, section, find, text, tier, reason, conflict, sources }, example: spec })
  }
  return parsed
}

function baseName(file: string) {
  return file.slice(file.lastIndexOf('/') + 1)
}

async function exampleFile(
  deps: ProposalDeps,
  spec: ExampleSpec,
  context: ProposalContext,
): Promise<ProposalFile | string> {
  if (!context.projectId) return say().k16
  if (spec.shot) {
    if (!deps.origins) return say().k15
    const taken = await deps.origins.snapshot(context.projectId, spec.shot, spec.version)
    if (!taken.ok) return taken.error
    const stored = deps.library.blobs.putBytes(taken.bytes)
    const extension = { 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg' }[taken.mimeType]
    const name = say().k55(spec.shot, spec.version ? say().k14(spec.version) : '', extension)
    return { blob: stored.hash, kind: 'image', size: stored.size, name }
  }
  let dir: string
  try {
    dir = await deps.projects.dirOf(context.projectId)
  } catch (error) {
    return say().k13((error as Error).message)
  }
  const relative = spec.file ?? ''
  let found: { file: string; size: number }
  try {
    found = await projectFile(dir, relative)
  } catch (error) {
    return (error as Error).message
  }
  const kind = exampleKindOf(kindByName(relative) ?? 'other')
  if (kind === 'image') {
    if (found.size > EXAMPLE_BYTES_LIMIT) return say().k12(EXAMPLE_BYTES_LIMIT / 1_000_000)
    const stored = deps.library.blobs.putBytes(await readFile(found.file))
    return { blob: stored.hash, kind, size: stored.size, name: baseName(relative) }
  }
  if (kind === 'video') {
    const bytes = await deps.media.stillOfFile(found.file, spec.at)
    if (!bytes) return say().k11(relative, spec.at)
    const stored = deps.library.blobs.putBytes(bytes)
    const seconds = Math.round(spec.at * 10) / 10
    return { blob: stored.hash, kind: 'image', size: stored.size, name: say().k10(baseName(relative), seconds) }
  }
  return say().k9(relative)
}

function targetFile(library: Library, styleId: string, exampleId: string, removal: boolean): ProposalFile | string {
  const found = library.example(styleId, exampleId)
  if (!found) return say().k8(exampleId)
  if (removal && found.source === 'materials') return say().k7(MATERIAL_EXAMPLE_KEPT())
  return { blob: found.hash, kind: found.kind, size: found.size, name: found.name }
}

function brief(proposal: StyleProposal) {
  return {
    id: proposal.id,
    style: proposal.styleId,
    kind: proposal.kind,
    section: proposal.section,
    ...(proposal.find ? { find: proposal.find } : {}),
    ...(proposal.exampleId ? { exampleId: proposal.exampleId } : {}),
    text: shownText(proposal),
    reason: proposal.reason,
    status: proposal.status,
    ...(proposal.edited ? { edited: true, proposedText: proposal.text } : {}),
    ...(proposal.adoptedVersion ? { version: proposal.adoptedVersion } : {}),
    ...(proposal.projectName ? { project: proposal.projectName } : {}),
    ...(proposal.stale ? { stale: say().k6 } : {}),
  }
}

const THREAD_SOURCES: readonly SourceKind[] = ['message', 'undo']

export function threadLink(threadId: string) {
  return `/t/${encodeURIComponent(threadId)}`
}

export function withThreadLink(source: ProposalSource, link: string): ProposalSource {
  return source.link || !THREAD_SOURCES.includes(source.kind) ? source : { ...source, link }
}

export async function proposeStyleChanges(
  deps: ProposalDeps,
  style: StyleDetail,
  sections: ReadonlySet<string>,
  fields: Record<string, unknown>,
  context: ProposalContext,
): Promise<CallToolResult> {
  if (!context.threadId) return errorResult(say().k5)
  const parsed = parseItems(fields.items, sections)
  if (typeof parsed === 'string') return errorResult(parsed)
  const items: NewProposal[] = []
  const failed: { index: number; reason: string }[] = []
  const here = threadLink(context.threadId)
  for (const [index, entry] of parsed.entries()) {
    const item = { ...entry.item, sources: entry.item.sources.map((source) => withThreadLink(source, here)) }
    const target = isExampleKind(item.kind) && item.find
    if (!entry.example && !target) {
      items.push({ ...item, example: null })
      continue
    }
    const file = entry.example
      ? await exampleFile(deps, entry.example, context)
      : targetFile(deps.library, style.id, item.find ?? '', !item.text)
    if (typeof file === 'string') failed.push({ index, reason: file })
    else items.push({ ...item, example: file })
  }
  const positions = parsed.map((_, index) => index).filter((index) => !failed.some((item) => item.index === index))
  const [projectName, threadTitle] = await Promise.all([
    context.projectId && deps.origins ? deps.origins.projectName(context.projectId) : null,
    deps.origins ? deps.origins.threadTitle(context.threadId) : null,
  ])
  const result = items.length
    ? deps.library.propose(style.id, items, {
        projectId: context.projectId,
        projectName,
        threadId: context.threadId,
        threadTitle,
        turnId: context.turnId,
      })
    : { ok: true as const, batch: null, proposals: [], refused: [] }
  if (!result.ok) return errorResult(result.error)
  const refused = [
    ...failed,
    ...result.refused.map((item) => ({ index: positions[item.index] ?? item.index, reason: item.reason })),
  ]
    .sort((a, b) => a.index - b.index)
    .map((item) => ({ item: item.index + 1, reason: item.reason }))
  const body = {
    ok: result.proposals.length > 0,
    ...(result.batch && result.proposals.length ? { batch: result.batch } : {}),
    proposals: result.proposals.map(brief),
    refused,
    note: result.proposals.length ? say().k4 : say().k3,
  }
  if (!result.batch || !result.proposals.length) return json(body)
  const title = say().k2(style.name, result.proposals.length)
  return {
    ...json(body),
    _meta: cardMeta({ window: STYLES_PLUGIN_ID, params: { [PROPOSAL_CARD_PARAM]: result.batch }, title }),
  }
}

export function listStyleProposals(library: Library, fields: Record<string, unknown>): CallToolResult {
  const id = str(fields.id).trim()
  if (id && !library.has(id)) return errorResult(say().k1(id))
  const status = str(fields.status) as ProposalStatus
  if (fields.status !== undefined && !PROPOSAL_STATUSES.includes(status))
    return errorResult(say().k54(PROPOSAL_STATUSES.join(say().k0)))
  const proposals = library.proposals({ ...(id ? { styleId: id } : {}), ...(status ? { status } : {}) })
  return json({
    total: proposals.length,
    proposals: proposals.map((proposal) => ({
      ...brief(proposal),
      styleName: proposal.styleName,
      kindName: localized(PROPOSAL_KIND_NAMES[proposal.kind]),
      statusName: localized(PROPOSAL_STATUS_NAMES[proposal.status]),
    })),
    link: id ? pageViewLink(STYLES_PLUGIN_ID, { params: { style: id } }) : undefined,
  })
}
