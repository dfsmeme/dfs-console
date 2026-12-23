import { agentCopy } from '@dfs/plugin-server/agent-language'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { type JianyingState, jianyingPercent } from '../../shared/jianying.ts'
import { jianyingText } from '../agent-text/jianying.ts'
import { toolTitlesCopy } from '../copy/tool-titles.ts'
import type { JianyingExports } from './manager.ts'

const say = () => agentCopy(jianyingText)
const WAIT_MS = 50_000
const ACTIONS = ['start', 'status', 'cancel'] as const

export const EXPORT_JIANYING = 'export_jianying'

const Arguments = z
  .object({ action: z.enum(ACTIONS).default('start'), draft_root: z.string().min(1).optional() })
  .strict()

export function jianyingTool(): Tool {
  const { exportJianying: title } = agentCopy(toolTitlesCopy)
  return {
    name: EXPORT_JIANYING,
    title,
    description: say().exportJianying,
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: [...ACTIONS], description: say().action },
        draft_root: { type: 'string', description: say().draftRoot },
      },
      additionalProperties: false,
    },
    annotations: { title, readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }
}

const text = (value: string, isError = false): CallToolResult => ({
  content: [{ type: 'text', text: value }],
  ...(isError ? { isError } : {}),
})

function stateText({ active, last }: JianyingState): CallToolResult {
  if (active) return text(say().running(active.name, say().steps[active.step], jianyingPercent(active)))
  if (!last) return text(say().none)
  if (last.state === 'failed') return text(say().failed(last.error ?? ''), true)
  if (last.state === 'canceled') return text(say().canceled)
  const done = last.target === 'folder' ? say().folder(last.name, last.root) : say().zip(last.name, last.root)
  return text([done, ...(last.notes.length ? [say().notes, ...last.notes.map((note) => `- ${note}`)] : [])].join('\n'))
}

export async function callJianyingTool(
  exports: JianyingExports,
  args: unknown,
  threadId: string | null,
): Promise<CallToolResult> {
  const parsed = Arguments.safeParse(args ?? {})
  if (!parsed.success) return text(say().badArguments(parsed.error.issues[0]?.message ?? ''), true)
  const { action, draft_root: root } = parsed.data
  if (action === 'cancel') exports.cancel()
  if (action === 'start') {
    const reply = await exports.start(root === undefined ? { target: 'folder' } : { target: 'zip', root }, threadId)
    if (!reply.ok) return text(reply.error, true)
  }
  return stateText(await exports.settle(WAIT_MS))
}
