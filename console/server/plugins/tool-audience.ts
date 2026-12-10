import type { IncomingMessage } from 'node:http'
import { CLIMB_AUDIENCE, toolListedFor } from '@dfs/contracts'

export const MCP_BODY_LIMIT = 64 * 1024 * 1024

function messages(value: unknown) {
  return Array.isArray(value) ? value : [value]
}

export function isToolsList(body: Buffer) {
  try {
    return messages(JSON.parse(body.toString('utf8'))).some(
      (message) => (message as { method?: unknown } | null)?.method === 'tools/list',
    )
  } catch {
    return false
  }
}

function filterMessage(message: unknown, audiences: ReadonlySet<string>) {
  const result = (message as { result?: { tools?: unknown } } | null)?.result
  if (!result || !Array.isArray(result.tools)) return message
  return {
    ...(message as object),
    result: { ...result, tools: result.tools.filter((tool) => toolListedFor(tool, audiences)) },
  }
}

function filterJson(text: string, audiences: ReadonlySet<string>) {
  try {
    const value: unknown = JSON.parse(text)
    const filtered = Array.isArray(value)
      ? value.map((message) => filterMessage(message, audiences))
      : filterMessage(value, audiences)
    return JSON.stringify(filtered)
  } catch {
    return text
  }
}

export function filterToolsList(body: string, contentType: string, audiences: ReadonlySet<string>) {
  if (/event-stream/i.test(contentType))
    return body
      .split(/(\r?\n)/)
      .map((line) =>
        line.startsWith('data:') ? `data: ${filterJson(line.slice('data:'.length).trim(), audiences)}` : line,
      )
      .join('')
  return /json/i.test(contentType) ? filterJson(body, audiences) : body
}

export function readBody(req: IncomingMessage, limit = MCP_BODY_LIMIT) {
  return new Promise<Buffer | null>((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size <= limit) chunks.push(chunk)
    })
    req.on('end', () => resolve(size > limit ? null : Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

export function threadAudiences(audience: string | null | undefined, improver: boolean): ReadonlySet<string> {
  const audiences = new Set<string>()
  if (audience) audiences.add(audience)
  if (improver) audiences.add(CLIMB_AUDIENCE)
  return audiences
}
