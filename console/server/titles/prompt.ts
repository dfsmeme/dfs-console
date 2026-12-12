import type { Language } from '@dfs/contracts'
import { THREAD_TITLE_MAX } from '../../shared/api.ts'
import { titlesAgentText } from '../agent-text/titles/titles.ts'

export const TITLE_MATERIAL_MAX = 2000

export const TITLE_SCHEMA = {
  type: 'object',
  properties: { title: { type: 'string' }, needsRefinement: { type: 'boolean' } },
  required: ['title', 'needsRefinement'],
  additionalProperties: false,
} as const

export interface TitleMaterial {
  language: Language
  project: string
  message: string
  cards: readonly string[]
  reply?: string | null
}

export interface ModelTitle {
  title: string
  needsRefinement: boolean
}

function clip(text: string) {
  const chars = Array.from(text.trim())
  return chars.length > TITLE_MATERIAL_MAX ? chars.slice(0, TITLE_MATERIAL_MAX).join('') : chars.join('')
}

export function titlePrompt(material: TitleMaterial) {
  const text = titlesAgentText[material.language]
  const parts = [text.task(material.project), '', text.message, clip(material.message)]
  if (material.cards.length) parts.push('', text.cards, ...material.cards.map((card) => `- ${card}`))
  if (material.reply?.trim()) parts.push('', text.reply, clip(material.reply))
  return parts.join('\n')
}

const QUOTES = '\u201c\u201d\u2018\u2019\u300c\u300d\u300e\u300f\u300a\u300b\u3008\u3009\u3010\u3011'
const EDGE_MARKS = new RegExp(`^[\\s"'${QUOTES}]+|[\\s"'${QUOTES}\u3002\uff0e.!\uff01]+$`, 'gu')

export function cleanTitle(raw: string) {
  const line = raw.replace(/\s+/g, ' ').replace(EDGE_MARKS, '').trim()
  if (!line || Array.from(line).length > THREAD_TITLE_MAX) return null
  return line
}

export function readModelTitle(value: unknown): ModelTitle | null {
  const parsed = typeof value === 'string' ? parseJson(value) : value
  if (!parsed || typeof parsed !== 'object') return null
  const { title, needsRefinement } = parsed as Record<string, unknown>
  if (typeof title !== 'string' || typeof needsRefinement !== 'boolean') return null
  const cleaned = cleanTitle(title)
  return cleaned ? { title: cleaned, needsRefinement } : null
}

function parseJson(text: string): unknown {
  const trimmed = text.trim()
  const start = trimmed.indexOf('{')
  const end = trimmed.lastIndexOf('}')
  if (start < 0 || end < start) return null
  try {
    return JSON.parse(trimmed.slice(start, end + 1))
  } catch {
    return null
  }
}
