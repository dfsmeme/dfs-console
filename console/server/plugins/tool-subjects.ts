const PER_THREAD = 400

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, field]) => field !== null && field !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return Object.fromEntries(entries.map(([key, field]) => [key, canonical(field)]))
  }
  return value === null || value === undefined ? null : String(value)
}

export function argsKey(args: unknown) {
  const value = args === null || args === undefined || args === '' ? {} : args
  return JSON.stringify(canonical(value))
}

export function inputKey(input: string) {
  if (!input.trim()) return argsKey({})
  try {
    return argsKey(JSON.parse(input))
  } catch {
    return null
  }
}

export interface ToolCall {
  id: string | number
  name: string
  args: unknown
}

export function toolCallsIn(body: Buffer | undefined): ToolCall[] {
  if (!body) return []
  let value: unknown
  try {
    value = JSON.parse(body.toString('utf8'))
  } catch {
    return []
  }
  return (Array.isArray(value) ? value : [value]).flatMap((message) => {
    const call = message as { method?: unknown; id?: unknown; params?: { name?: unknown; arguments?: unknown } } | null
    if (call?.method !== 'tools/call') return []
    if (typeof call.id !== 'string' && typeof call.id !== 'number') return []
    if (typeof call.params?.name !== 'string') return []
    return [{ id: call.id, name: call.params.name, args: call.params.arguments }]
  })
}

export class ToolSubjects {
  readonly #byThread = new Map<string, Map<string, string>>()

  remember(threadId: string, toolName: string, args: unknown, subject: string, turnId: string | null = null) {
    const subjects = this.#byThread.get(threadId) ?? new Map<string, string>()
    const key = `${turnId ?? ''}\n${toolName}\n${argsKey(args)}`
    subjects.delete(key)
    subjects.set(key, subject)
    if (subjects.size > PER_THREAD) subjects.delete(subjects.keys().next().value as string)
    this.#byThread.set(threadId, subjects)
  }

  find(threadId: string, toolName: string, input: string, turnId: string | null = null) {
    const key = inputKey(input)
    if (key === null) return null
    return this.#byThread.get(threadId)?.get(`${turnId ?? ''}\n${toolName}\n${key}`) ?? null
  }
}
