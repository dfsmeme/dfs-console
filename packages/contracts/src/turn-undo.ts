import { z } from 'zod'
import { CONTRACTS_COPY } from './copy.ts'
import { copyOf } from './i18n.ts'

export const TURN_THREAD_HEADER = 'x-dfs-thread-id'
export const TURN_ID_HEADER = 'x-dfs-turn-id'

export const TURN_UNDO_ITEMS_LIMIT = 50
export const TURN_UNDO_FILES_LIMIT = 20
export const TURN_UNDO_TEXT_LIMIT = 300
export const TURN_UNDO_ITEM_LIMIT = 80

const TurnKey = z.string().min(1).max(200)

export const TURN_UNDO_ACTIONS = ['check', 'apply'] as const

export const TurnUndoRequest = z.object({
  threadId: TurnKey,
  turnId: TurnKey,
  action: z.enum(TURN_UNDO_ACTIONS),
  confirmed: z.boolean().default(false),
})

export type TurnUndoRequest = z.infer<typeof TurnUndoRequest>

export const TurnUndoReport = z.object({
  ok: z.boolean(),
  error: z.string().max(TURN_UNDO_TEXT_LIMIT).nullable().default(null),
  changed: z.boolean(),
  summary: z.string().max(TURN_UNDO_TEXT_LIMIT).nullable().default(null),
  items: z.array(z.string().max(TURN_UNDO_ITEM_LIMIT)).max(TURN_UNDO_ITEMS_LIMIT).default([]),
  conflicts: z.array(z.string().max(TURN_UNDO_ITEM_LIMIT)).max(TURN_UNDO_ITEMS_LIMIT).default([]),
  blocked: z.string().max(TURN_UNDO_TEXT_LIMIT).nullable().default(null),
  files: z.array(z.string().min(1).max(500)).max(TURN_UNDO_FILES_LIMIT).default([]),
  undone: z.boolean().default(false),
})

export type TurnUndoReport = z.infer<typeof TurnUndoReport>

export function clipTurnUndoItems(items: readonly string[]) {
  const clipped = items.map((item) =>
    item.length > TURN_UNDO_ITEM_LIMIT ? `${item.slice(0, TURN_UNDO_ITEM_LIMIT - 1)}…` : item,
  )
  if (clipped.length <= TURN_UNDO_ITEMS_LIMIT) return clipped
  return [
    ...clipped.slice(0, TURN_UNDO_ITEMS_LIMIT - 1),
    copyOf(CONTRACTS_COPY).moreItems(clipped.length - TURN_UNDO_ITEMS_LIMIT + 1),
  ]
}

export function clipTurnUndoText(text: string) {
  return text.length > TURN_UNDO_TEXT_LIMIT ? `${text.slice(0, TURN_UNDO_TEXT_LIMIT - 1)}…` : text
}
