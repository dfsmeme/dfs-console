import { z } from 'zod'
import { CONTRACTS_COPY } from './copy.ts'
import { type Language, localizedText, textLanguage } from './i18n.ts'

export const CLIMB_SEVERITIES = ['critical', 'major', 'minor'] as const
export type ClimbSeverity = (typeof CLIMB_SEVERITIES)[number]

export const CLIMB_ROUNDS_DEFAULT = 5
export const CLIMB_ROUNDS_MAX = 10
export const CLIMB_FRAMES_LIMIT = 24
export const CLIMB_CAPTURE_WAIT_SECONDS = 45
export const CLIMB_SCOPE_LIMIT = 200
export const CLIMB_CONTENT_LIMIT = 60_000

export const CLIMB_RESULTS = ['commit', 'proposal'] as const
export type ClimbResult = (typeof CLIMB_RESULTS)[number]

export const ClimbSlug = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/)

export const ClimbDimension = z.object({
  id: ClimbSlug,
  name: localizedText(16),
})
export type ClimbDimension = z.infer<typeof ClimbDimension>

export const ClimbScopeItem = z.object({
  id: z.string().trim().min(1).max(200),
  label: z.string().trim().min(1).max(200),
  group: z.string().trim().min(1).max(40).nullable(),
  detail: z.string().max(400).nullable().default(null),
})
export type ClimbScopeItem = z.infer<typeof ClimbScopeItem>

export const ClimbScopeResponse = z.object({
  items: z.array(ClimbScopeItem).max(CLIMB_SCOPE_LIMIT),
  problem: z.string().nullable(),
})
export type ClimbScopeResponse = z.infer<typeof ClimbScopeResponse>

export const ClimbCaptureRequest = z.object({
  root: z.string().min(1),
  scope: z.array(z.string().min(1)).max(CLIMB_SCOPE_LIMIT),
  dimensions: z.array(ClimbSlug).max(8),
  waitSeconds: z.number().min(0).max(50),
  climbId: z.string().min(1).max(100).optional(),
  round: z.number().int().min(0).optional(),
})
export type ClimbCaptureRequest = z.infer<typeof ClimbCaptureRequest>

export const ClimbCapturedFrame = z.object({
  label: z.string().min(1).max(200),
  at: z.number().min(0),
  scope: z.string().nullable(),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  data: z.string().min(1),
})
export type ClimbCapturedFrame = z.infer<typeof ClimbCapturedFrame>

export const ClimbCaptureResponse = z.discriminatedUnion('done', [
  z.object({ done: z.literal(false), progress: z.string() }),
  z.object({
    done: z.literal(true),
    frames: z.array(ClimbCapturedFrame).max(CLIMB_FRAMES_LIMIT),
    report: z.string(),
    failed: z.number().int().min(0).nullable(),
    problem: z.string().nullable(),
    content: z.string().max(CLIMB_CONTENT_LIMIT).optional(),
    empty: z.boolean().optional(),
  }),
])
export type ClimbCaptureResponse = z.infer<typeof ClimbCaptureResponse>

export const CLIMB_STATUSES = ['draft', 'running', 'stopped', 'interrupted', 'closed'] as const
export type ClimbStatus = (typeof CLIMB_STATUSES)[number]

export const CLIMB_ROUND_STATUSES = ['improving', 'capturing', 'reviewing', 'done', 'failed', 'interrupted'] as const
export type ClimbRoundStatus = (typeof CLIMB_ROUND_STATUSES)[number]

export interface HostClimbFrame {
  hash: string
  mimeType: string
  label: string
  at: number
  scope: string | null
}

export interface HostClimbIssue {
  severity: ClimbSeverity
  scope: string | null
  at: number | null
  text: string
}

export interface HostClimbRound {
  n: number
  status: ClimbRoundStatus
  commit: string | null
  changes: string | null
  frames: HostClimbFrame[]
  report: string | null
  failed: number | null
  issues: HostClimbIssue[] | null
  review: string | null
  note: string | null
}

export interface HostClimb {
  id: string
  title: string
  target: string
  status: ClimbStatus
  threadId: string
  improverThreadId: string
  link: string
  rounds: HostClimbRound[]
  recommended: number | null
}

export interface HostClimbsResponse {
  climbs: HostClimb[]
}

export interface HostClimbCheckout {
  root: string
}

export const HOST_CLIMBS_PATH = '/host/climbs'

export function hostClimbCheckoutPath(id: string, n: number) {
  return `${HOST_CLIMBS_PATH}/${encodeURIComponent(id)}/rounds/${n}/checkout`
}

export function hostClimbMediaPath(hash: string) {
  return `${HOST_CLIMBS_PATH}/media/${hash}`
}

export function climbRoundName(n: number, language: Language = textLanguage()) {
  return CONTRACTS_COPY[language].climbRound(n)
}
