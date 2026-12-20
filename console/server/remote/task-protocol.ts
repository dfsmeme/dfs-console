import { ASSET_ID_PATTERN, copyOf, REMOTE_REF_PREFIX } from '@dfs/contracts'
import { DELEGATED_THREAD_PREFIX } from '@dfs/contracts/uploads'
import { z } from 'zod'
import { REMOTE_SCOPES } from '../../shared/api.ts'
import { delegationCopy } from '../copy/delegation.ts'
import { RemoteError } from './files.ts'
import { unverifiedTask } from './project-access.ts'

export const delegatedPrefix = DELEGATED_THREAD_PREFIX
export const delegatedTurn = (id: string) => `turn_delegated_${id}`
export function delegatedSession(id?: string | null) {
  return id?.startsWith(delegatedPrefix) === true
}

export function delegatedProject(id?: string | null) {
  return id?.startsWith(`${REMOTE_REF_PREFIX}${delegatedPrefix}`) === true
}

const session = z
  .string()
  .startsWith(delegatedPrefix)
  .refine((s) => z.uuid().safeParse(s.slice(delegatedPrefix.length)).success)
const key = z.string().length(44)
const epoch = z.string().regex(/^[a-zA-Z0-9_-]{24}$/)
const hash = z.string().regex(/^[a-f0-9]{64}$/)
const project = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-zA-Z0-9_-]+$/)
const target = z.strictObject({
  projectKey: key,
  projectEpoch: epoch.nullable(),
  projectId: project,
  agentKey: key,
  operatorKey: key,
  agentEpoch: epoch,
  grant: epoch,
})
export type Target = z.infer<typeof target>
export const intentSchema = target.extend({
  id: z.uuid(),
  session,
  stamp: hash,
  digest: hash,
  assets: z.array(z.string().regex(new RegExp(`^${ASSET_ID_PATTERN}$`))).max(32),
})
export type Intent = z.infer<typeof intentSchema>
const questions = { questions: z.literal(true).optional(), answerTo: z.uuid().optional() }
export const TaskRequest = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('check'), target }),
  z.strictObject({ action: z.literal('register'), intent: intentSchema }),
  z.strictObject({ action: z.literal('claim'), intent: intentSchema }),
  z.strictObject({ action: z.literal('visible'), id: z.uuid(), stage: z.enum(['inspect', 'receipt']) }),
  z.strictObject({ action: z.literal('received'), target, receipt: epoch, attempt: epoch }),
  z.strictObject({ action: z.literal('approve-history'), attempt: epoch, digest: hash }),
  z.strictObject({ action: z.literal('decide-history'), id: z.uuid(), ticket: epoch, digest: hash }),
  z.strictObject({ action: z.literal('reconfirm'), id: z.uuid() }),
  z.strictObject({ action: z.literal('valid'), id: z.uuid(), finalizing: z.boolean() }),
  z.strictObject({ action: z.literal('invalidate'), id: z.uuid() }),
  z.strictObject({ action: z.literal('release'), id: z.uuid() }),
  z.strictObject({ action: z.literal('inspect'), target, session: session.optional(), task: z.uuid().optional() }),
  z.strictObject({
    action: z.literal('submit'),
    ...questions,
    intent: intentSchema,
    text: z.string().trim().min(1).max(64000),
    language: z.enum(['zh', 'en']),
  }),
])
export type TaskRequest = z.infer<typeof TaskRequest>
export const HistoryGrant = z.strictObject({
  lineage: hash,
  stamp: hash,
  operatorGeneration: z.number().int().nonnegative(),
  agentGeneration: z.number().int().nonnegative(),
  expiresAt: z.number().int().positive(),
})
export type HistoryGrant = z.infer<typeof HistoryGrant>
export const HistoryReview = z.strictObject({ grant: HistoryGrant, ticket: epoch.nullable() })
export const HistoryDecision = z.strictObject({ digest: hash, sequence: z.number().int().positive() })

export const Availability = z.strictObject({
  scopes: z.array(z.enum(REMOTE_SCOPES)),
  stamp: hash,
  lineage: hash,
  name: z.string().max(400),
  machine: z.string().max(200),
  generation: z.number().int().nonnegative(),
  epoch: epoch.nullable(),
})
export type Availability = z.infer<typeof Availability>

const Selection = z.strictObject({
  project: z.string().min(1).max(200),
  agent: z.string().min(1).max(80),
  grant: epoch,
  session: session.optional(),
})
export const Inspection = Selection.extend({ task: z.uuid().optional() })
export const Submission = Selection.extend({
  ...questions,
  media: z.array(z.string().min(1).max(120)).max(32).optional(),
  session,
  id: z.uuid(),
  text: z.string().trim().min(1).max(64000),
  stamp: hash,
  language: z.enum(['zh', 'en']),
})

export function checked<T>(schema: z.ZodType<T>, value: unknown) {
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw unverifiedTask()
  return parsed.data
}

export function problem(code: keyof typeof delegationCopy.zh) {
  return new RemoteError(code, copyOf(delegationCopy)[code])
}
