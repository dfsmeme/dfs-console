import { z } from 'zod'
import { CONTRACTS_COPY } from './copy.ts'
import {
  copyOf,
  formatList,
  type Language,
  type LocalizedText,
  localized,
  localizedText,
  textLanguage,
} from './i18n.ts'

export const SettingName = z.string().regex(/^[a-z][a-zA-Z0-9]{0,47}$/)

export const SettingKey = z.string().regex(/^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9-]{0,47}){1,3}$/)

export type SettingKey = z.infer<typeof SettingKey>

export const SettingValue = z.union([z.boolean(), z.number(), z.string()])

export type SettingValue = z.infer<typeof SettingValue>

const SettingOption = z.object({ value: z.string().min(1).max(64), label: localizedText(64) })

export const SettingInput = z.discriminatedUnion('type', [
  z.object({ type: z.literal('boolean') }),
  z
    .object({
      type: z.literal('number'),
      min: z.number(),
      max: z.number(),
      step: z.number().positive().optional(),
      unit: localizedText(16).optional(),
    })
    .refine((input) => input.min <= input.max, { error: () => copyOf(CONTRACTS_COPY).settings.minOverMax }),
  z.object({
    type: z.literal('string'),
    maxLength: z.number().int().positive().max(4096).default(1024),
    placeholder: localizedText(200).optional(),
    optional: z.boolean().optional(),
  }),
  z
    .object({ type: z.literal('enum'), options: z.array(SettingOption).min(1).max(32) })
    .refine((input) => new Set(input.options.map((option) => option.value)).size === input.options.length, {
      error: () => copyOf(CONTRACTS_COPY).settings.optionRepeated,
    }),
])

export type SettingInput = z.infer<typeof SettingInput>

export const SettingApplies = z.enum(['now', 'restart'])

export type SettingApplies = z.infer<typeof SettingApplies>

export type SettingCheck = { ok: true; value: SettingValue } | { ok: false; error: string }

function isStepAligned(value: number, min: number, step: number) {
  const steps = (value - min) / step
  return Math.abs(steps - Math.round(steps)) < 1e-9
}

export function settingNumberText(value: number, unit: LocalizedText | undefined, language: Language = textLanguage()) {
  const text = localized(unit ?? null, language)
  return text ? `${value}${language === 'en' && /^[a-z]/i.test(text) ? ' ' : ''}${text}` : String(value)
}

export function checkSettingValue(
  input: SettingInput,
  value: unknown,
  language: Language = textLanguage(),
): SettingCheck {
  const copy = CONTRACTS_COPY[language].settings
  switch (input.type) {
    case 'boolean':
      return typeof value === 'boolean' ? { ok: true, value } : { ok: false, error: copy.pickOnOff }
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return { ok: false, error: copy.number }
      const text = (n: number) => settingNumberText(n, input.unit, language)
      if (value < input.min || value > input.max) {
        return { ok: false, error: copy.between(text(input.min), text(input.max)) }
      }
      if (input.step !== undefined && !isStepAligned(value, input.min, input.step)) {
        return { ok: false, error: copy.multiple(text(input.step)) }
      }
      return { ok: true, value }
    }
    case 'string': {
      if (typeof value !== 'string') return { ok: false, error: copy.text }
      const text = value.trim()
      if (!text) return input.optional ? { ok: true, value: '' } : { ok: false, error: copy.empty }
      if (text.length > input.maxLength) return { ok: false, error: copy.tooLong(input.maxLength) }
      return { ok: true, value: text }
    }
    case 'enum':
      return typeof value === 'string' && input.options.some((option) => option.value === value)
        ? { ok: true, value }
        : {
            ok: false,
            error: copy.onlyOptions(
              formatList(
                input.options.map((option) => localized(option.label, language)),
                language,
              ),
            ),
          }
  }
}

export const SettingDeclaration = z
  .object({
    name: SettingName,
    label: localizedText(64),
    description: localizedText(500).optional(),
    group: localizedText(32).optional(),
    input: SettingInput,
    default: SettingValue,
    applies: SettingApplies.default('now'),
  })
  .superRefine((declaration, ctx) => {
    const checked = checkSettingValue(declaration.input, declaration.default)
    if (!checked.ok)
      ctx.addIssue({
        code: 'custom',
        path: ['default'],
        message: copyOf(CONTRACTS_COPY).settings.badDefault(checked.error),
      })
  })

export type SettingDeclaration = z.infer<typeof SettingDeclaration>
