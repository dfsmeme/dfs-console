import { copyOf, STYLE_LOOK, STYLE_NAME_LIMIT, STYLE_SECTION_LIMIT } from '@dfs/contracts'
import { CAPTION_LIMIT, type StyleDetail, type StyleExample, type UpdateBody } from '../../../shared/api'
import { draftCopy } from '../copy/library/draft'

export interface ExampleMeta {
  caption: string
  section: string | null
}

export interface Draft {
  name: string
  brand: boolean
  sections: Record<string, string>
  examples: Record<string, ExampleMeta>
}

export function draftOf(style: Pick<StyleDetail, 'name' | 'brand' | 'sections' | 'examples'>): Draft {
  return {
    name: style.name,
    brand: style.brand,
    sections: { ...style.sections },
    examples: Object.fromEntries(
      style.examples.map((example) => [example.id, { caption: example.caption, section: example.section }]),
    ),
  }
}

export function metaOf(draft: Draft, example: StyleExample): ExampleMeta {
  return draft.examples[example.id] ?? { caption: example.caption, section: example.section }
}

function sameSections(a: Record<string, string>, b: Record<string, string>) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].every((key) => (a[key] ?? '').trim() === (b[key] ?? '').trim())
}

function sameExamples(a: Record<string, ExampleMeta>, b: Record<string, ExampleMeta>) {
  return Object.entries(a).every(([id, meta]) => {
    const other = b[id]
    return !other || (meta.caption.trim() === other.caption.trim() && meta.section === other.section)
  })
}

export function sameDraft(a: Draft, b: Draft) {
  return (
    a.name.trim() === b.name.trim() &&
    a.brand === b.brand &&
    sameSections(a.sections, b.sections) &&
    sameExamples(a.examples, b.examples)
  )
}

type Kept = Pick<StyleDetail, 'name' | 'sections'>

export type DraftProblem = { field: 'name' } | { field: 'section'; id: string } | { field: 'example'; id: string }

export function sectionProblem(text: string, kept = '') {
  const length = text.trim().length
  return length > STYLE_SECTION_LIMIT && text.trim() !== kept.trim()
    ? copyOf(draftCopy).tooLong(STYLE_SECTION_LIMIT, length)
    : null
}

export function captionProblem(text: string) {
  return text.trim().length > CAPTION_LIMIT ? copyOf(draftCopy).captionTooLong(CAPTION_LIMIT) : null
}

export function nameProblem(name: string, kept = '') {
  return name.trim() !== kept.trim() && name.trim().length > STYLE_NAME_LIMIT
    ? copyOf(draftCopy).nameTooLong(STYLE_NAME_LIMIT)
    : null
}

export function draftProblem(draft: Draft, base?: Kept): DraftProblem | null {
  if (nameProblem(draft.name, base?.name)) return { field: 'name' }
  const section = Object.entries(draft.sections).find(([id, text]) => sectionProblem(text, base?.sections[id]))
  if (section) return { field: 'section', id: section[0] }
  const example = Object.entries(draft.examples).find(([, meta]) => captionProblem(meta.caption))
  return example ? { field: 'example', id: example[0] } : null
}

export function canSave(draft: Draft, base?: Kept) {
  return Boolean(draft.name.trim() && !draftProblem(draft, base))
}

export function isUsageEmpty(sections: Record<string, string>) {
  return Object.values(sections).every((text) => !text.trim())
}

export function lookOf(draft: Draft) {
  return draft.sections[STYLE_LOOK] ?? ''
}

export function updateBody(draft: Draft, base: StyleDetail): UpdateBody {
  const sections = Object.fromEntries(
    [...new Set([...Object.keys(base.sections), ...Object.keys(draft.sections)])].map((id) => [
      id,
      (draft.sections[id] ?? '').trim(),
    ]),
  )
  return {
    name: draft.name.trim(),
    brand: draft.brand,
    sections,
    examples: base.examples.map((example) => {
      const meta = metaOf(draft, example)
      return { id: example.id, caption: meta.caption.trim(), section: meta.section }
    }),
    version: base.version,
  }
}

export type Incoming = 'adopt' | 'rebase' | 'conflict'

export function incomingOf(base: StyleDetail, draft: Draft, latest: StyleDetail): Incoming {
  const before = draftOf(base)
  const after = draftOf(latest)
  if (sameDraft(draft, before) || sameDraft(draft, after)) return 'adopt'
  return sameDraft(before, after) ? 'rebase' : 'conflict'
}

export type Loaded = { base: StyleDetail; draft: Draft; newer: StyleDetail | null }

export function receive(current: Loaded | null, latest: StyleDetail): Loaded {
  if (!current) return { base: latest, draft: draftOf(latest), newer: null }
  if (latest.version < current.base.version) return current
  if (latest.version === current.base.version)
    return JSON.stringify(latest.draft) === JSON.stringify(current.base.draft)
      ? current
      : { ...current, base: { ...current.base, draft: latest.draft } }
  const incoming = incomingOf(current.base, current.draft, latest)
  if (incoming === 'adopt') return { base: latest, draft: draftOf(latest), newer: null }
  if (incoming === 'rebase') return { ...current, base: latest, newer: null }
  return { ...current, newer: latest }
}
