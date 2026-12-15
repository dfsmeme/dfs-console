import { COMPOSE_TEXT_LIMIT, copyOf, VIEW_IMAGE_LIMIT } from '@dfs/contracts'
import { HANDOFF_CARD_LIMIT } from '../../../shared/api'
import { reviewAgentText } from '../agent-text/lib/review'
import { reviewCopy } from '../copy/lib/review'
import { type HandoffDraft, totalImages } from './handoff'
import type { Note } from './review-store'

export function sortedNotes(notes: Note[]) {
  const positions = new Map<string, number>()
  for (const note of notes) positions.set(note.cluster, Math.min(positions.get(note.cluster) ?? Infinity, note.order))
  const order = (note: Note) => positions.get(note.cluster) ?? note.order
  return [...notes].sort(
    (a, b) =>
      a.group - b.group || order(a) - order(b) || a.cluster.localeCompare(b.cluster, undefined, { numeric: true }),
  )
}

export function planNotes(notes: Note[], cards: HandoffDraft[]) {
  const copy = copyOf(reviewCopy)
  const say = copyOf(reviewAgentText)
  const available = Math.max(0, VIEW_IMAGE_LIMIT - totalImages(cards))
  const chosen = new Set(
    notes
      .filter((note) => note.image)
      .sort((a, b) => Number(b.focused) - Number(a.focused))
      .slice(0, available),
  )
  const images: HandoffDraft['images'] = []
  const instructions = new Map<string, string>()
  const lines: string[] = []
  let group: number | undefined
  for (const [index, note] of notes.entries()) {
    if (group !== note.group) {
      group = note.group
      lines.push(note.heading)
    }
    for (const [id, text] of Object.entries(note.instructions)) instructions.set(id, text)
    const picture = note.image && chosen.has(note) ? say.image(images.push(note.image)) : note.missing
    lines.push([`${index + 1}. ${note.where}`, note.detail, note.text, picture].filter(Boolean).join('\n   '))
  }
  const text = [...instructions.values(), ...lines].join('\n\n')
  const error = !notes.length
    ? null
    : cards.length >= HANDOFF_CARD_LIMIT
      ? copy.full
      : text.length > COMPOSE_TEXT_LIMIT
        ? copy.long
        : null
  const card: HandoffDraft = {
    key: 'review',
    title: copy.title(notes.length),
    text,
    images,
    handoff: null,
    pick: null,
    draft: '',
  }
  return { chosen, error, card }
}
