import { copyOf, semicolon } from '@dfs/contracts'
import { opsCopy } from './copy/ops.ts'

export type Op = Record<string, unknown> & { op: string }

export interface OpsFailed {
  ok: false
  error: string
  conflict: boolean
  target: string | null
}

export class OpError extends Error {
  readonly conflict: boolean
  readonly target: string | null
  constructor(message: string, options: { conflict?: boolean; target?: string | null } = {}) {
    super(message)
    this.conflict = options.conflict ?? false
    this.target = options.target ?? null
  }
}

export function opsFailed(error: unknown): OpsFailed {
  if (!(error instanceof OpError)) throw error
  return { ok: false, error: error.message, conflict: error.conflict, target: error.target }
}

export function text(op: Op, field: string): string {
  const value = op[field]
  if (typeof value !== 'string' || !value) throw new OpError(copyOf(opsCopy).needField(op.op, field))
  return value
}

export function record(value: unknown, what: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new OpError(copyOf(opsCopy).badFormat(what))
  return value as Record<string, unknown>
}

export function only(value: Record<string, unknown>, fields: readonly string[]) {
  return Object.fromEntries(fields.filter((field) => value[field] !== undefined).map((field) => [field, value[field]]))
}

interface Parser<T> {
  safeParse(
    value: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } }
}

export function parsed<T>(parser: Parser<T>, value: unknown, what: string, target: string | null = null): T {
  const result = parser.safeParse(value)
  if (result.success) return result.data
  const issues = result.error.issues.slice(0, 3).map((issue) => `${issue.path.join('.')} ${issue.message}`.trim())
  throw new OpError(copyOf(opsCopy).whatIssues(what, issues.join(semicolon())), { target })
}

export function freshId(base: string, taken: ReadonlySet<string>, from = 1) {
  const stem = base.slice(0, 27)
  for (let n = from; ; n += 1) if (!taken.has(`${stem}${n}`)) return `${stem}${n}`
}
