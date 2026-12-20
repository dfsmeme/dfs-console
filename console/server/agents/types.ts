import { copyOf, type Language } from '@dfs/contracts'
import type {
  AgentFailure,
  ApprovalDecision,
  ApprovalRequest,
  ItemStatus,
  ModelTraits,
  PermissionMode,
  ProviderId,
  ProviderStatus,
  ProviderVersionAdvisory,
  QuestionAnswer,
  ThreadItem,
  ToolImage,
} from '../../shared/api.ts'
import { typesCopy } from '../copy/agents/types.ts'
import type { AgentMcpServer } from '../plugins/agent-tools.ts'
import type { UpdatePlan } from './maintenance.ts'
import type { SessionConfig } from './session-config.ts'
import type { AgentSkills } from './skills.ts'

export interface ApprovalAnswer {
  decision: ApprovalDecision
  feedback: string | null
  answers?: QuestionAnswer[]
}

export type TurnOutcome =
  | { status: 'completed' }
  | { status: 'interrupted'; reason: string | null }
  | { status: 'failed'; error: string; failure?: AgentFailure }

export interface ToolImageData {
  mimeType: string
  data: string
  caption: string | null
}

export interface AgentSink {
  item(itemId: string, item: ThreadItem, streaming?: boolean): void
  toolConflict?(itemId: string): void
  image(image: ToolImageData): ToolImage | null
  approval(itemId: string | null, request: ApprovalRequest, signal?: AbortSignal): Promise<ApprovalAnswer>
  providerSession(sessionId: string): void
  providerModel?(sessionId: string, model: string): void
  predictionInvalidated?(turnId: string): void
  turnEnded(outcome: TurnOutcome, requestId?: string): void
}

export async function requestApproval(
  sink: AgentSink,
  aborts: Set<AbortController>,
  itemId: string | null,
  request: ApprovalRequest,
) {
  const abort = new AbortController()
  aborts.add(abort)
  try {
    return await sink.approval(itemId, request, abort.signal)
  } finally {
    aborts.delete(abort)
  }
}

export interface AgentImage {
  mimeType: string
  data: string
  path: string | null
}

export interface TurnRequest {
  promptSuggestions?: boolean
  beforeSend?: () => void
  onAccepted?: () => void
  freshThread?: boolean
  turnId: string
  text: string
  images?: AgentImage[]
  steerId?: string
  model: string
  permissionMode: PermissionMode
  traits?: ModelTraits
  onPreparing?: () => void
}

export interface SteerRequest {
  beforeSend?: () => void
  onAccepted?: () => void
  steerId: string
  text: string
  images: AgentImage[]
}

export type SteerOutcome = 'delivered' | 'missed' | 'unknown'

export interface AgentSession {
  cancelPrediction?(): void
  predictionCurrent?(turnId: string): boolean
  predict?(turnId: string, current: () => boolean): Promise<string | null>
  readonly retryingInput?: boolean
  startTurn(request: TurnRequest): Promise<void>
  steer(request: SteerRequest): Promise<SteerOutcome>
  stop(): Promise<void>
  setPermissionMode(mode: PermissionMode): Promise<void>
  setModel(model: string): Promise<void>
  close(): Promise<void>
}

export interface RemoteCodexPlace {
  key: string
  home: string
  workDir: string
  isolation?: (executable: string) => string
}

export interface SessionContext {
  codexLocalOnly?: boolean
  threadId: string
  cwd: string
  providerSessionId: string | null
  resume: boolean
  model: string
  permissionMode: PermissionMode
  mcpServers: AgentMcpServer[]
  mcpToolAllowed?(server: string, tool: string): Promise<boolean>
  instructions?: string
  language?: Language
  skills?: AgentSkills | null
  readDirs?: readonly string[]
  remote?: RemoteCodexPlace
  sink: AgentSink
}

export interface AgentProvider {
  readonly id: ProviderId
  readonly codexTestLogin?: boolean
  readonly localCodex?: AgentProvider
  readonly localSelected?: boolean
  status(options?: { refresh?: boolean }): Promise<ProviderStatus>
  invalidate(): void
  config(): SessionConfig
  sharesSubscription?(): boolean
  newSessionId(): string | null
  open(context: SessionContext): AgentSession
  toolName?(server: string, tool: string): string
  advise?(status: ProviderStatus): ProviderVersionAdvisory | null
  updatePlan?(status: ProviderStatus): UpdatePlan | null
  shutdown(): Promise<void>
}

export const OUTPUT_LIMIT = 20_000

export function settledStatus(turn: 'completed' | 'interrupted' | 'failed'): ItemStatus {
  return turn === 'completed' ? 'completed' : turn === 'interrupted' ? 'interrupted' : 'failed'
}

export function clipOutput(text: string) {
  if (text.length <= OUTPUT_LIMIT) return text
  return copyOf(typesCopy).clipped(
    text.slice(0, OUTPUT_LIMIT / 2),
    text.length - OUTPUT_LIMIT,
    text.slice(-OUTPUT_LIMIT / 2),
  )
}

export function compactJson(value: unknown) {
  try {
    const text = JSON.stringify(value, null, 2) ?? ''
    return clipOutput(text)
  } catch {
    return String(value)
  }
}

type Part = Record<string, unknown>

const SAVED_IMAGE_NOTE = /^\[Image: source: [^\]]+\]$/

export function isSavedImageNote(text: string) {
  return SAVED_IMAGE_NOTE.test(text.trim())
}

function partText(part: Part) {
  return typeof part.text === 'string' ? part.text : null
}

function partImage(part: Part): { mimeType: string; data: string } | null {
  if (part.type !== 'image') return null
  if (typeof part.data === 'string' && typeof part.mimeType === 'string') {
    return { mimeType: part.mimeType, data: part.data }
  }
  const source = part.source as Part | undefined
  if (source?.type === 'base64' && typeof source.data === 'string' && typeof source.media_type === 'string') {
    return { mimeType: source.media_type, data: source.data }
  }
  return null
}

export function contentImages(content: unknown): ToolImageData[] {
  if (!Array.isArray(content)) return []
  const images: ToolImageData[] = []
  let caption: string | null = null
  for (const raw of content) {
    if (!raw || typeof raw !== 'object') continue
    const part = raw as Part
    const image = partImage(part)
    if (image) {
      images.push({ ...image, caption })
      caption = null
      continue
    }
    const text = part.type === 'text' ? partText(part)?.trim() : undefined
    if (text && !isSavedImageNote(text)) caption = text
  }
  return images
}

export function imageKey(image: Pick<ToolImage, 'hash' | 'caption'>) {
  return `${image.hash}:${image.caption ?? ''}`
}

export function storeImages(sink: Pick<AgentSink, 'image'>, images: ToolImageData[]) {
  const stored = new Map<string, ToolImage>()
  for (const image of images) {
    const saved = sink.image(image)
    if (saved && !stored.has(imageKey(saved))) stored.set(imageKey(saved), saved)
  }
  return [...stored.values()]
}

export function mcpToolName(provider: Pick<AgentProvider, 'toolName'>, server: string, tool: string) {
  return provider.toolName?.(server, tool) ?? `mcp__${server.replace(/[^A-Za-z0-9_]/g, '_')}__${tool}`
}
