import { localized, STYLE_SECTION_LIMIT, StyleId } from '@dfs/contracts'
import { z } from 'zod'
import {
  CAPTION_LIMIT,
  CURATION_CARRIES,
  CURATION_KINDS,
  CURATION_REASON_LIMIT,
  type CurationRecord,
  EXAMPLE_SOURCES,
  PACKAGE_ENTRIES_LIMIT,
  PROPOSAL_CONFLICT_LIMIT,
  PROPOSAL_KINDS,
  PROPOSAL_REASON_LIMIT,
  PROPOSAL_SOURCE_LABEL_LIMIT,
  PROPOSAL_SOURCES_LIMIT,
  PROPOSAL_TEXT_LIMIT,
  RESTORED_BEFORE,
  SECTION_ID_PATTERN,
  SOURCE_KINDS,
} from '../shared/api.ts'
import { isExampleKind, PROPOSAL_KIND_NAMES } from '../shared/proposals.ts'

export const MANIFEST_FILE = 'style.json'
export const USAGE_FILE = 'usage.md'
export const MATERIALS_DIR = 'materials/'
export const EXAMPLES_DIR = 'examples/'
export const COVER_FILE = 'cover'
export const PROPOSALS_FILE = 'proposals.md'
export const ORIGINALS_DIR = 'originals/'
export const CURATION_FILE = 'curation.md'
export const PACKAGE_FORMAT = 'dfs-style'
export const PACKAGE_FORMAT_VERSION = 2
export const MANIFEST_BYTES_LIMIT = 2_000_000
export const USAGE_BYTES_LIMIT = 2_000_000

const SECTION_MARK = /^<!-- dfs-style-section: ([a-z][a-z0-9-]{0,31}) -->$/

const ManifestExample = z.object({
  id: z.string().max(64),
  file: z.string().min(1).max(2048),
  source: z.enum(EXAMPLE_SOURCES),
  name: z.string().min(1).max(1024),
  caption: z.string().max(CAPTION_LIMIT),
  section: z.string().regex(SECTION_ID_PATTERN).nullable(),
  counter: z.boolean().optional(),
})

const ManifestProposal = z.object({
  id: z.string().max(64),
  kind: z.enum(PROPOSAL_KINDS),
  section: z.string().regex(SECTION_ID_PATTERN),
  find: z.string().max(STYLE_SECTION_LIMIT).nullable(),
  text: z.string().max(PROPOSAL_TEXT_LIMIT),
  reason: z.string().max(PROPOSAL_REASON_LIMIT),
  conflict: z
    .object({ chapter: z.string().max(PROPOSAL_CONFLICT_LIMIT), says: z.string().max(PROPOSAL_CONFLICT_LIMIT) })
    .nullable(),
  sources: z
    .array(
      z.object({
        kind: z.enum(SOURCE_KINDS),
        label: z.string().max(PROPOSAL_SOURCE_LABEL_LIMIT),
        link: z.string().max(2000).nullable(),
      }),
    )
    .max(PROPOSAL_SOURCES_LIMIT),
  projectName: z.string().max(200).nullable(),
  threadTitle: z.string().max(500).nullable(),
  createdAt: z.int(),
  decidedAt: z.int(),
  adoptedVersion: z.int().positive().nullable(),
  example: z.string().max(500).nullable().optional(),
})

const ManifestOriginal = z.object({
  path: z.string().min(1).max(1024),
  file: z.string().min(1).max(2048),
})

const CurationPath = z.string().min(1).max(1024).nullable()

const ManifestCuration = z.object({
  entries: z
    .array(
      z.object({
        id: z.string().max(64),
        kind: z.enum(CURATION_KINDS),
        path: CurationPath,
        original: CurationPath,
        reason: z.string().max(CURATION_REASON_LIMIT),
        carry: z.enum(CURATION_CARRIES).nullable(),
        restored: z.boolean().optional(),
      }),
    )
    .max(PACKAGE_ENTRIES_LIMIT),
  dropped: z
    .array(
      z.object({
        kind: z.enum(CURATION_KINDS),
        path: CurationPath,
        original: CurationPath,
        reason: z.string().max(CURATION_REASON_LIMIT),
        why: z.string().max(CURATION_REASON_LIMIT).nullable(),
      }),
    )
    .max(PACKAGE_ENTRIES_LIMIT),
  base: z.int().positive().nullable(),
  restored: z
    .array(
      z.object({
        path: z.string().min(1).max(1024),
        blob: z
          .string()
          .regex(/^[0-9a-f]{64}$/)
          .nullable(),
      }),
    )
    .max(PACKAGE_ENTRIES_LIMIT)
    .optional(),
})

export const Manifest = z.object({
  format: z.literal(PACKAGE_FORMAT),
  formatVersion: z.union([z.literal(1), z.literal(PACKAGE_FORMAT_VERSION)]),
  id: StyleId,
  name: z.string(),
  brand: z.boolean(),
  cover: z.string().min(1).max(2048).nullable(),
  version: z.int().positive(),
  exportedAt: z.int(),
  usage: z.string().min(1).max(2048),
  examples: z.array(ManifestExample).max(PACKAGE_ENTRIES_LIMIT),
  proposals: z.array(ManifestProposal).max(PACKAGE_ENTRIES_LIMIT).optional(),
  originals: z.array(ManifestOriginal).max(PACKAGE_ENTRIES_LIMIT).optional(),
  curation: ManifestCuration.optional(),
})

export type Manifest = z.infer<typeof Manifest>
export type ManifestExample = z.infer<typeof ManifestExample>
export type ManifestProposal = z.infer<typeof ManifestProposal>

export type ManifestRead = { ok: true; manifest: Manifest } | { ok: false; error: string } | null

export function readManifest(bytes: Uint8Array | null): ManifestRead {
  if (!bytes) return null
  let raw: unknown
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object' || (raw as { format?: unknown }).format !== PACKAGE_FORMAT) return null
  const parsed = Manifest.safeParse(raw)
  if (parsed.success) return { ok: true, manifest: parsed.data }
  const issue = parsed.error.issues[0]
  return {
    ok: false,
    error: `${MANIFEST_FILE} 不对：${issue?.path.join('.') || '整份'} ${issue?.message ?? ''}`.trim(),
  }
}

export interface UsageSection {
  id: string
  name: string
  text: string
}

export function usageMarkdown(name: string, sections: readonly UsageSection[]) {
  const parts = [`# ${name}`]
  for (const section of sections) {
    if (!section.text.trim()) continue
    parts.push(`## ${section.name}`, `<!-- dfs-style-section: ${section.id} -->`, section.text.trim())
  }
  return `${parts.join('\n\n')}\n`
}

export function usageNames(markdown: string): Record<string, string> {
  const names: Record<string, string> = {}
  let heading = ''
  for (const line of markdown.split(/\r?\n/)) {
    const id = SECTION_MARK.exec(line.trim())?.[1]
    if (id && heading) names[id] = heading
    if (line.trim()) heading = /^##\s+(.+)$/.exec(line)?.[1]?.trim() ?? ''
  }
  return names
}

export function parseUsage(markdown: string): Record<string, string> {
  const lines = markdown.split(/\r?\n/)
  const marks = lines.flatMap((line, at) => {
    const match = SECTION_MARK.exec(line.trim())
    return match?.[1] ? [{ id: match[1], at }] : []
  })
  const sections: Record<string, string> = {}
  for (const [index, mark] of marks.entries()) {
    const next = marks[index + 1]
    let end = next ? next.at : lines.length
    if (next) {
      let heading = next.at - 1
      while (heading > mark.at && !lines[heading]?.trim()) heading -= 1
      if (heading > mark.at && /^##\s/.test(lines[heading] ?? '')) end = heading
    }
    const text = lines
      .slice(mark.at + 1, end)
      .join('\n')
      .trim()
    if (text) sections[mark.id] = text
  }
  return sections
}

export function exampleFileName(index: number, name: string) {
  const base = name.slice(name.lastIndexOf('/') + 1).replace(/[\\/:*?"<>|\p{Cc}]/gu, '_') || 'example'
  return `${EXAMPLES_DIR}${String(index + 1).padStart(3, '0')}-${base}`
}

function day(at: number) {
  const date = new Date(at)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function quoted(text: string) {
  return text
    .trim()
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')
}

export function proposalsMarkdown(
  name: string,
  records: readonly ManifestProposal[],
  sectionName: (id: string) => string,
) {
  const parts = [`# ${name}：采纳过的加固`]
  for (const [index, record] of records.entries()) {
    const head = [`用法「${sectionName(record.section)}」`, localized(PROPOSAL_KIND_NAMES[record.kind], 'zh')]
    if (record.adoptedVersion) head.push(`第 ${record.adoptedVersion} 版`)
    const lines = [`## ${index + 1}. ${head.join(' · ')}`]
    const removed = Boolean(record.find) && !record.text.trim()
    if (isExampleKind(record.kind)) {
      const name = record.example ?? record.find ?? ''
      if (removed) lines.push(`去掉示例：${name}`)
      else lines.push(`${record.find ? '改示例的说明' : '加示例'}：${name}\n\n${quoted(record.text)}`)
    } else if (removed) lines.push(`去掉：\n\n${quoted(record.find ?? '')}`)
    else {
      if (record.find) lines.push(`原来：\n\n${quoted(record.find)}`)
      lines.push(`${record.find ? '改成' : '加'}：\n\n${quoted(record.text)}`)
    }
    lines.push(`为什么：${record.reason}`)
    if (record.conflict) lines.push(`和资料不同：${record.conflict.chapter}（资料写的是：${record.conflict.says}）`)
    if (record.sources.length) lines.push(`来源：${record.sources.map((source) => source.label).join('；')}`)
    const where = [
      record.projectName && `项目 ${record.projectName}`,
      record.threadTitle && `对话「${record.threadTitle}」`,
    ]
    lines.push([...where.filter(Boolean), `${day(record.decidedAt)} 采纳`].join('，'))
    parts.push(lines.join('\n\n'))
  }
  return `${parts.join('\n\n')}\n`
}

const KIND_NAMES = { edit: '改', remove: '去掉', add: '新加' } as const
const CARRY_NAMES = { kept: '沿用', new: '新加' } as const

export function curationMarkdown(name: string, record: CurationRecord) {
  const parts = [`# ${name}：整理记录`, '资料对原件的每处改动。原件在 originals/，整理好的资料在 materials/。']
  for (const kind of CURATION_KINDS) {
    const lines = record.entries
      .filter((entry) => entry.kind === kind)
      .map((entry) => {
        const where =
          entry.kind === 'remove'
            ? entry.original
            : entry.kind === 'edit' && entry.original && entry.original !== entry.path
              ? `${entry.original} → ${entry.path}`
              : entry.path
        const carry = entry.carry ? `（${CARRY_NAMES[entry.carry]}）` : ''
        const restored = entry.restored ? `（${RESTORED_BEFORE()}）` : ''
        return `- \`${where}\`${carry}${restored} — ${entry.reason}`
      })
    if (lines.length) parts.push(`## ${KIND_NAMES[kind]}`, lines.join('\n'))
  }
  if (record.dropped.length) {
    const lines = record.dropped.map((entry) => {
      const where = entry.kind === 'remove' ? entry.original : entry.path
      return `- ${KIND_NAMES[entry.kind]}：\`${where}\` — ${entry.why ?? entry.reason}`
    })
    parts.push('## 不再需要', lines.join('\n'))
  }
  if (record.restored.length)
    parts.push(
      '## 负责人恢复过原样',
      record.restored
        .map(
          (file) =>
            `- \`${file.path}\` — ${file.blob === null ? '去掉了助手新加的' : '用原件'}，导入新版本时原件没变就不再改`,
        )
        .join('\n'),
    )
  return `${parts.join('\n\n')}\n`
}
