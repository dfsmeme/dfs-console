import { z } from 'zod'
import { CONTRACTS_COPY } from './copy.ts'
import { copyOf } from './i18n.ts'
import { ULID_PATTERN } from './ids.ts'

export const STYLES_PLUGIN_ID = 'styles'
export const STYLE_CURATION_AUDIENCE = 'curation'

export const STYLE_ID_PATTERN = new RegExp(`^sty_${ULID_PATTERN}$`)
export const STYLE_NAME_LIMIT = 60
export const STYLE_SECTION_LIMIT = 20000
export const STYLE_COVER_BYTES_LIMIT = 5_000_000

export const STYLE_OVERVIEW = 'overview'
export const STYLE_LOOK = 'look'
export const STYLE_FIXED_SECTIONS = [STYLE_OVERVIEW, STYLE_LOOK] as const

export const STYLES_API = {
  list: 'api/styles',
  item: (id: string) => `api/styles/${encodeURIComponent(id)}`,
  cover: (id: string) => `api/styles/${encodeURIComponent(id)}/cover`,
  shownCover: (id: string) => `api/styles/${encodeURIComponent(id)}/shown-cover`,
} as const

export const StyleId = z.string().regex(STYLE_ID_PATTERN, { error: () => copyOf(CONTRACTS_COPY).styleId })

const StyleName = z
  .string()
  .trim()
  .min(1, { error: () => copyOf(CONTRACTS_COPY).styleNameEmpty })
  .max(STYLE_NAME_LIMIT)

const SectionText = z.string().trim().max(STYLE_SECTION_LIMIT)

export const SHOWN_COVERS = ['cover', 'example', 'swatch'] as const

export const ShownCover = z.enum(SHOWN_COVERS).nullable()

export type ShownCover = z.infer<typeof ShownCover>

export const StyleBrief = z.object({
  id: StyleId,
  name: StyleName,
  brand: z.boolean(),
  cover: z.boolean(),
  shownCover: ShownCover,
  look: SectionText,
  sectionExamples: z.record(z.string(), z.int().nonnegative()),
  version: z.int().positive(),
  updatedAt: z.int(),
  deleted: z.boolean(),
})

export type StyleBrief = z.infer<typeof StyleBrief>

export const StyleList = z.object({ styles: z.array(StyleBrief) })

export type StyleList = z.infer<typeof StyleList>

export const StyleCreate = z.object({
  name: StyleName,
  look: SectionText.default(''),
  brand: z.boolean().default(false),
  coverPng: z.base64().nullable().default(null),
})

export type StyleCreate = z.infer<typeof StyleCreate>

export const StyleResponse = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), style: StyleBrief }),
  z.object({ ok: z.literal(false), error: z.string(), curating: z.boolean().optional() }),
])

export type StyleResponse = z.infer<typeof StyleResponse>

export const STORYBOARD_STYLE_USES_PATH = 'api/style-uses'

export const StoryboardStyleUses = z.object({ styles: z.array(StyleId) })

export type StoryboardStyleUses = z.infer<typeof StoryboardStyleUses>
