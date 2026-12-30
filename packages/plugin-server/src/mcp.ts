import type { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'

export async function answerMcp(server: Server, request: Request): Promise<Response> {
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  await server.connect(transport)
  try {
    return await transport.handleRequest(request)
  } finally {
    await transport.close().catch(() => {})
    await server.close().catch(() => {})
  }
}

export function errorResult(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

export function textResult(text: string): CallToolResult {
  return { content: [{ type: 'text', text }] }
}

export function jsonResult(value: unknown, meta: Record<string, unknown> | null = null): CallToolResult {
  return { ...textResult(JSON.stringify(value, null, 2)), ...(meta ? { _meta: meta } : {}) }
}

export function tool(
  name: string,
  title: string,
  description: string,
  properties: Record<string, object>,
  required: string[],
  hints: { readOnly?: boolean; destructive?: boolean } = {},
): Tool {
  return {
    name,
    title,
    description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
    annotations: {
      title,
      readOnlyHint: hints.readOnly ?? false,
      destructiveHint: hints.destructive ?? false,
      idempotentHint: hints.readOnly ?? false,
      openWorldHint: false,
    },
  }
}
