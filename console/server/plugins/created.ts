import type { IncomingMessage } from 'node:http'
import { cardOf, createdTargetsOf, type PluginCard, subjectOf, type ViewLinkTarget } from '@dfs/contracts'
import type { ConsoleEvent } from '../../shared/api.ts'
import type { AgentTools } from './agent-tools.ts'

export const CREATED_BODY_LIMIT = 32 * 1024 * 1024

function messagesOf(body: string, contentType: string) {
  if (contentType.includes('text/event-stream')) {
    return body
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice('data:'.length).trim())
  }
  return contentType.includes('json') ? [body] : []
}

function parsed(text: string): unknown[] {
  try {
    const value: unknown = JSON.parse(text)
    return Array.isArray(value) ? value : [value]
  } catch {
    return []
  }
}

interface ResultMeta {
  id: unknown
  meta: object
}

function metaOfMessage(message: unknown): ResultMeta[] {
  if (!message || typeof message !== 'object') return []
  const result = (message as { result?: unknown }).result
  if (!result || typeof result !== 'object') return []
  if ((result as { isError?: unknown }).isError === true) return []
  const meta = (result as { _meta?: unknown })._meta
  return meta && typeof meta === 'object' ? [{ id: (message as { id?: unknown }).id, meta }] : []
}

function resultMetas(body: string, contentType: string | undefined) {
  return messagesOf(body, (contentType ?? '').toLowerCase())
    .flatMap(parsed)
    .flatMap(metaOfMessage)
}

export function metasInMcpResponse(body: string, contentType: string | undefined): unknown[] {
  return resultMetas(body, contentType).map((found) => found.meta)
}

export interface ResultSubject {
  id: string | number
  subject: string
}

function subjectsOf(found: readonly ResultMeta[]): ResultSubject[] {
  return found.flatMap(({ id, meta }) => {
    const subject = subjectOf(meta)
    return subject && (typeof id === 'string' || typeof id === 'number') ? [{ id, subject }] : []
  })
}

export function subjectsInMcpResponse(body: string, contentType: string | undefined): ResultSubject[] {
  return subjectsOf(resultMetas(body, contentType))
}

export function createdInMcpResponse(body: string, contentType: string | undefined): ViewLinkTarget[] {
  return metasInMcpResponse(body, contentType).flatMap(createdTargetsOf)
}

export function cardsInMcpResponse(body: string, contentType: string | undefined): PluginCard[] {
  return cardsOf(metasInMcpResponse(body, contentType))
}

function cardsOf(metas: readonly unknown[]) {
  return metas.flatMap((meta) => {
    const card = cardOf(meta)
    return card ? [card] : []
  })
}

export interface ToolResultMeta {
  targets: ViewLinkTarget[]
  cards: PluginCard[]
  subjects: ResultSubject[]
}

export function watchToolMeta(response: IncomingMessage, found: (meta: ToolResultMeta) => void) {
  if ((response.statusCode ?? 0) >= 400) return
  const contentType = String(response.headers['content-type'] ?? '')
  if (!/json|event-stream/i.test(contentType)) return
  const chunks: Buffer[] = []
  let size = 0
  response.on('data', (chunk: Buffer) => {
    size += chunk.length
    if (size <= CREATED_BODY_LIMIT) chunks.push(chunk)
  })
  response.on('end', () => {
    if (size > CREATED_BODY_LIMIT) return
    const results = resultMetas(Buffer.concat(chunks).toString('utf8'), contentType)
    const metas = results.map((entry) => entry.meta)
    const targets = metas.flatMap(createdTargetsOf)
    const cards = cardsOf(metas)
    const subjects = subjectsOf(results)
    if (targets.length || cards.length || subjects.length) found({ targets, cards, subjects })
  })
}

export interface CreatedWiring {
  publish: (event: ConsoleEvent) => void
  agentTools: Pick<AgentTools, 'onCreated'>
  creatorOf: (projectId: string) => { threadId: string; turnId: string } | null
}

export function wireCreatedNotices({ publish, agentTools, creatorOf }: CreatedWiring) {
  agentTools.onCreated = (notice) => publish({ type: 'created', ...notice })
  return (projectId: string, targets: ViewLinkTarget[]) => {
    const creator = creatorOf(projectId)
    if (creator) publish({ type: 'created', projectId, ...creator, targets })
    return creator?.threadId ?? null
  }
}
