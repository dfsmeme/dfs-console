import { ASSETS_PLUGIN_ID, assetIdsIn, copyOf, VIEW_IMAGE_LIMIT } from '@dfs/contracts'
import {
  HANDOFF_CARD_LIMIT,
  type HandoffCardInput,
  type MessageInput,
  type PickInfo,
  type ThreadItem,
  type ToolImage,
  type UploadImage,
} from '../../../shared/api'
import { handoffCopy } from '../copy/lib/handoff'
import type { UploadChoice } from './uploads/thread-selection'
import type { ViewCompose } from './view-bridge'

export interface HandoffDraft {
  grantGeneration?: number
  upload?: UploadChoice
  source?: ViewCompose['source']
  preview?: ViewCompose['preview']
  key: string
  title: string
  text: string
  images: UploadImage[]
  pick: PickInfo | null
  handoff: string | null
  draft: string
}

export const FALLBACK_TITLE_MAX = 40
export const LEGACY_REVIEW_PREFIX = '\u5ba1\u7247\u6279\u6ce8\uff1a'
export const HANDOFF_LIMIT_MESSAGE = (): string => copyOf(handoffCopy).limit(HANDOFF_CARD_LIMIT)

export function isHandoffCompose(compose: ViewCompose) {
  return Boolean(compose.title || compose.images?.length || compose.pick)
}

function clip(line: string, max: number) {
  const chars = Array.from(line)
  return chars.length <= max ? line : `${chars.slice(0, max).join('')}…`
}

export function pickLabel(pick: PickInfo) {
  return pick.text ? copyOf(handoffCopy).pickLabel(pick.target.name, pick.text) : pick.target.name
}

export function handoffDraft(compose: ViewCompose, key: string): HandoffDraft {
  const text = compose.text.trim()
  const firstLine = text.split('\n')[0]?.trim() ?? ''
  const title = compose.title?.trim() || (compose.pick ? pickLabel(compose.pick) : clip(firstLine, FALLBACK_TITLE_MAX))
  return {
    ...(compose.source ? { source: compose.source } : {}),
    ...(compose.preview ? { preview: compose.preview } : {}),
    key,
    title,
    text,
    images: (compose.images ?? []).map((image) => ({ data: image.data, mimeType: image.mimeType })),
    pick: compose.pick ?? null,
    handoff: compose.handoff ?? null,
    draft: compose.draft?.trim() ?? '',
  }
}

export function composerAddition(compose: ViewCompose) {
  const draft = compose.draft?.trim() ?? ''
  if (isHandoffCompose(compose)) return draft
  return draft ? `${compose.text}\n${draft}` : compose.text
}

export function addHandoff(cards: HandoffDraft[], card: HandoffDraft) {
  const same = card.handoff ? cards.findIndex((entry) => entry.handoff === card.handoff) : -1
  if (same >= 0) return cards.map((entry, index) => (index === same ? card : entry))
  return cards.length >= HANDOFF_CARD_LIMIT ? null : [...cards, card]
}

function draftLineStart(text: string, draft: string) {
  if (!draft) return -1
  let from = text.length
  while (from >= 0) {
    const start = text.lastIndexOf(draft, from)
    if (start < 0) return -1
    const end = start + draft.length
    const opens = start === 0 || text[start - 1] === '\n'
    const closes = end === text.length || text[end] === '\n'
    if (opens && closes) return start
    from = start - 1
  }
  return -1
}

export function hasDraftLine(text: string, draft: string) {
  return draftLineStart(text, draft) >= 0
}

export function removeDraftLine(text: string, draft: string) {
  const start = draftLineStart(text, draft)
  if (start < 0) return text
  const end = start + draft.length
  if (start > 0) return text.slice(0, start - 1) + text.slice(end)
  return text.slice(text[end] === '\n' ? end + 1 : end)
}

export function textAfterSend(current: string, sent: string) {
  return current !== sent && current.startsWith(sent) ? current.slice(sent.length).replace(/^\s+/, '') : current
}

export interface CardImages {
  kept: UploadImage[]
  omitted: number
}

export function imageBudget(cards: HandoffDraft[]): CardImages[] {
  let left = VIEW_IMAGE_LIMIT
  const plans: CardImages[] = cards.map(() => ({ kept: [], omitted: 0 }))
  for (let index = cards.length - 1; index >= 0; index--) {
    const images = cards[index]?.images ?? []
    const kept = left > 0 ? images.slice(-left) : []
    left -= kept.length
    plans[index] = { kept, omitted: images.length - kept.length }
  }
  return plans
}

export function totalImages(cards: HandoffDraft[]) {
  return cards.reduce((sum, card) => sum + card.images.length, 0)
}

export interface StackNote {
  tone: 'muted' | 'warning'
  text: string
}

export function stackNotes(cards: HandoffDraft[]): StackNote[] {
  const notes: StackNote[] = []
  const images = totalImages(cards)
  if (cards.length >= HANDOFF_CARD_LIMIT) {
    notes.push({ tone: 'warning', text: copyOf(handoffCopy).limitReached(HANDOFF_CARD_LIMIT) })
  } else if (cards.length > 1) {
    notes.push({ tone: 'muted', text: copyOf(handoffCopy).cards(cards.length) })
  }
  if (images > VIEW_IMAGE_LIMIT) {
    notes.push({
      tone: 'warning',
      text: copyOf(handoffCopy).tooManyImages(images, VIEW_IMAGE_LIMIT),
    })
  }
  return notes
}

export interface Outgoing {
  message: MessageInput
  handoffs: string[]
}

function cardInput(card: HandoffDraft, images: CardImages, words: string): HandoffCardInput {
  return {
    ...(card.source ? { source: card.source } : {}),
    ...(card.preview ? { preview: card.preview } : {}),
    title: card.title,
    text: card.text,
    ...(card.pick ? { pick: card.pick } : {}),
    ...(images.kept.length ? { images: images.kept } : {}),
    ...(images.omitted ? { omittedImages: images.omitted } : {}),
    ...(hasDraftLine(words, card.draft) ? { request: card.draft } : {}),
  }
}

export function outgoingMessage(cards: HandoffDraft[], text: string): Outgoing | null {
  const words = text.trim()
  if (!cards.length) return words ? { message: { text: words }, handoffs: [] } : null
  const budget = imageBudget(cards)
  return {
    message: {
      text: words,
      cards: cards.map((card, index) => cardInput(card, budget[index] ?? { kept: [], omitted: 0 }, words)),
    },
    handoffs: cards.flatMap((card) => (card.handoff ? [card.handoff] : [])),
  }
}

type UserItem = Extract<ThreadItem, { type: 'user' }>

export interface ShownCard {
  source?: ViewCompose['source']
  preview?: ViewCompose['preview']
  key: string
  title: string
  text: string
  pick: PickInfo | null
  images: ToolImage[]
  omittedImages: number
}

export function shownCards(item: UserItem): { cards: ShownCard[]; words: string } | null {
  if (item.cards?.length) {
    const cards = item.cards.map((card, index) => ({
      ...(card.source ? { source: card.source } : {}),
      ...(card.preview ? { preview: card.preview } : {}),
      key: `card-${index}`,
      title: card.title,
      text: card.text,
      pick: card.pick ?? null,
      images: card.images ?? [],
      omittedImages: card.omittedImages ?? 0,
    }))
    return { cards, words: item.text }
  }
  const legacy = { key: 'card-0', pick: item.pick ?? null, images: item.images ?? [], omittedImages: 0 }
  if (item.card) return { cards: [{ ...item.card, ...legacy }], words: item.text }
  if (!item.text.startsWith(LEGACY_REVIEW_PREFIX)) return null
  const title = item.text.split('\n')[0]?.trim() ?? ''
  return { cards: [{ title, text: item.text, ...legacy }], words: '' }
}

export function refillCards(cards: readonly ShownCard[]) {
  return cards.flatMap((card) =>
    card.source?.window === ASSETS_PLUGIN_ID || (!card.source && assetIdsIn(card.text).length)
      ? [{ title: card.title, text: card.text, ...(card.source ? { source: card.source } : {}) }]
      : [],
  )
}
