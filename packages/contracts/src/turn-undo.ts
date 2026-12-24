import { z } from 'zod'
import { CONTRACTS_COPY } from './copy.ts'
import { copyOf } from './i18n.ts'
import { ULID_PATTERN } from './ids.ts'

export const TURN_THREAD_HEADER = 'x-dfs-thread-id'
export const TURN_ID_HEADER = 'x-dfs-turn-id'
export const REMOTE_THREAD_PREFIX = 'remote:'
export const REMOTE_ADOPTION_HEADER = 'x-dfs-remote-adoption'
export const REMOTE_MACHINE_HEADER = 'x-dfs-remote-machine'

export function isRemoteThread(thread: string | null | undefined) {
  return typeof thread === 'string' && thread.startsWith(REMOTE_THREAD_PREFIX)
}

export function remotePeerPrefix(thread: string) {
  const end = thread.indexOf(':', REMOTE_THREAD_PREFIX.length)
  return end < 0 ? thread : thread.slice(0, end + 1)
}

export const CODEX_THREAD_PREFIX = 'codex:'
const CODEX_THREAD = new RegExp(`^${CODEX_THREAD_PREFIX}(prj_${ULID_PATTERN}):([A-Za-z0-9_-]{8,80})$`)

export function codexThreadKey(projectId: string, thread: string) {
  return `${CODEX_THREAD_PREFIX}${projectId}:${thread}`
}

export function parseCodexThread(key: string | null | undefined) {
  const match = CODEX_THREAD.exec(key ?? '')
  return match ? { projectId: match[1] as string, thread: match[2] as string } : null
}

export const TURN_UNDO_ITEMS_LIMIT = 50
export const TURN_UNDO_FILES_LIMIT = 20
export const TURN_UNDO_TEXT_LIMIT = 300
export const TURN_UNDO_ITEM_LIMIT = 80

export const TOOL_WRITES_HEADER = 'x-dfs-tool-writes'
const WRITES_HEADER_LIMIT = 8192
const Digest = z.string().regex(/^[a-f0-9]{64}$/)
const ToolFileWrite = z
  .object({
    path: z
      .string()
      .min(1)
      .max(500)
      .refine(
        (path) =>
          !/[\\:]/.test(path) &&
          !path.includes('\0') &&
          path.split('/').every((part) => part && part !== '.' && part !== '..' && part.toLowerCase() !== '.git'),
      ),
    before: Digest.nullable(),
    after: Digest,
  })
  .strict()
export type ToolFileWrite = z.infer<typeof ToolFileWrite>

const WriteReceipt = z
  .object({
    id: z.string().regex(/^[a-zA-Z0-9_-]{22}$/),
    files: z
      .array(ToolFileWrite)
      .min(1)
      .max(TURN_UNDO_FILES_LIMIT)
      .refine((files) => new Set(files.map(({ path }) => path)).size === files.length),
  })
  .strict()

function joined(files: readonly ToolFileWrite[]) {
  const byPath = new Map<string, ToolFileWrite>()
  for (const file of files) {
    const earlier = byPath.get(file.path)
    if (earlier && earlier.after !== file.before) return files
    byPath.set(file.path, earlier ? { ...file, before: earlier.before } : file)
  }
  return [...byPath.values()]
}

export function encodeToolWrites(id: string, files: readonly ToolFileWrite[]) {
  const parsed = WriteReceipt.safeParse({ id, files: joined(files) })
  if (!parsed.success) return null
  const header = encodeURIComponent(JSON.stringify(parsed.data))
  return header.length <= WRITES_HEADER_LIMIT ? header : null
}

export function decodeToolWrites(id: string, header: unknown) {
  if (typeof header !== 'string' || header.length > WRITES_HEADER_LIMIT) return null
  try {
    const receipt = WriteReceipt.safeParse(JSON.parse(decodeURIComponent(header)))
    return receipt.success && receipt.data.id === id ? receipt.data.files : null
  } catch {
    return null
  }
}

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
