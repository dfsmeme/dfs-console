import { z } from 'zod'
import { CONTRACTS_COPY } from './copy.ts'
import { copyOf } from './i18n.ts'
import { ULID_PATTERN } from './ids.ts'

export const EFFECT_CURATION_AUDIENCE = 'effect-curation'
export const EFFECT_ID_PATTERN = new RegExp(`^eff_${ULID_PATTERN}$`)
export const EFFECT_DRAFT_SUFFIX = '@draft'
export const EDITOR_EFFECT_WINDOW = 'effect'
export const EDITOR_EFFECT_KEY = 'effect'

export const EffectId = z.string().regex(EFFECT_ID_PATTERN, { error: () => copyOf(CONTRACTS_COPY).effectId })

export const EFFECTS_API = {
  list: 'api/effects',
  cover: (id: string) => `api/effects/${encodeURIComponent(id)}/cover`,
  bench: (id: string, draft: boolean) => `api/effects/${encodeURIComponent(id)}/bench${draft ? '?draft=1' : ''}`,
} as const

export function effectDemoKey(id: string, draft: boolean) {
  return draft ? `${id}${EFFECT_DRAFT_SUFFIX}` : id
}

export function parseEffectDemoKey(key: string): { id: string; draft: boolean } | null {
  const draft = key.endsWith(EFFECT_DRAFT_SUFFIX)
  const id = draft ? key.slice(0, -EFFECT_DRAFT_SUFFIX.length) : key
  return EFFECT_ID_PATTERN.test(id) ? { id, draft } : null
}

export const EffectBrief = z.object({
  id: EffectId,
  name: z.string(),
  summary: z.string(),
  cover: z.boolean(),
})

export type EffectBrief = z.infer<typeof EffectBrief>

export const EffectList = z.object({ effects: z.array(EffectBrief) })

export type EffectList = z.infer<typeof EffectList>

export const EffectBench = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    id: EffectId,
    name: z.string(),
    draft: z.boolean(),
    version: z.int().positive().nullable(),
    dir: z.string().min(1),
  }),
  z.object({ ok: z.literal(false), error: z.string() }),
])

export type EffectBench = z.infer<typeof EffectBench>
