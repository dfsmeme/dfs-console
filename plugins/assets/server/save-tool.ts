import path from 'node:path'
import { ASSETS_PLUGIN_ID, copyOf, listSeparator, pageViewLink, withSubject } from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { formatBytes } from '../shared/bytes.ts'
import { saveText } from './agent-text/save.ts'
import { CollectError, type CollectItem, type CollectView, refusalText } from './collector.ts'
import { toolTitlesCopy } from './copy/tool-titles.ts'

const say = () => agentCopy(saveText)

export const SAVE_TO_LIBRARY = 'save_to_library'
export const SAVE_LIMIT = 50
export const SAVE_WAIT_LIMIT_SECONDS = 50
export const SAVE_WAIT_DEFAULT_SECONDS = 45

export interface SaveTools {
  inWorktree(threadId: string): Promise<boolean | null>
  run(projectId: string, paths: readonly string[], threadId: string, waitMs: number): Promise<CollectView>
}

export function assetLink(id: string) {
  return pageViewLink(ASSETS_PLUGIN_ID, { params: { asset: id } })
}

export function namesSubject(names: readonly string[]) {
  if (names.length <= 2) return names.join(listSeparator())
  return copyOf(toolTitlesCopy).andMore(names.slice(0, 2).join(listSeparator()), names.length)
}

export function saveTool(): Tool {
  const copy = say()
  return {
    name: SAVE_TO_LIBRARY,
    title: copyOf(toolTitlesCopy).saveToLibrary,
    description: [copy.what, copy.when, copy.after, copy.slow].join(''),
    inputSchema: {
      type: 'object',
      properties: {
        paths: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          maxItems: SAVE_LIMIT,
          description: copy.paths(SAVE_LIMIT),
        },
        wait_seconds: {
          type: 'number',
          minimum: 0,
          maximum: SAVE_WAIT_LIMIT_SECONDS,
          description: copy.wait(SAVE_WAIT_DEFAULT_SECONDS, SAVE_WAIT_LIMIT_SECONDS),
        },
      },
      required: ['paths'],
      additionalProperties: false,
    },
    annotations: {
      title: copyOf(toolTitlesCopy).saveToLibrary,
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }
}

function errorResult(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

function itemLine(item: CollectItem) {
  if (item.state === 'added' || item.state === 'stored') return say().line(item.path, item.asset.id, item.asset.name)
  if (item.state === 'refused') return say().problem(item.path, refusalText(item.refusal))
  return item.path
}

export function savedText(view: CollectView) {
  const copy = say()
  const groups = [
    { states: ['added'], head: copy.added },
    { states: ['stored'], head: copy.stored },
    { states: ['refused'], head: copy.refused },
    { states: ['stopped'], head: copy.stopped },
    { states: ['waiting', 'running'], head: copy.left },
  ]
  const lines = groups.flatMap(({ states, head }) => {
    const items = view.items.filter((item) => states.includes(item.state))
    return items.length ? [head(items.length), ...items.map(itemLine)] : []
  })
  if (!view.ended)
    lines.unshift(copy.progress(formatBytes(view.bytesDone), formatBytes(view.bytesTotal), SAVE_TO_LIBRARY))
  if (view.items.some((item) => 'asset' in item)) lines.push(copy.link(assetLink('ID').replace(/ID$/, '<ID>')))
  return lines.join('\n')
}

export async function callSave(
  tools: SaveTools,
  fields: Record<string, unknown>,
  projectId: string | null,
  threadId: string | null,
): Promise<CallToolResult> {
  const { paths, wait_seconds: wait } = fields
  if (
    !Array.isArray(paths) ||
    paths.length < 1 ||
    paths.length > SAVE_LIMIT ||
    !paths.every((each): each is string => typeof each === 'string' && each.trim() !== '')
  )
    return errorResult(say().needPaths(SAVE_LIMIT))
  if (wait !== undefined && (typeof wait !== 'number' || !Number.isFinite(wait) || wait < 0))
    return errorResult(say().badWait)
  if (!projectId) return errorResult(say().noProject)
  const inWorktree = threadId ? await tools.inWorktree(threadId) : null
  if (!threadId || inWorktree === null) return errorResult(say().unknownThread)
  if (inWorktree) return errorResult(say().worktree)
  const seconds = Math.min(SAVE_WAIT_LIMIT_SECONDS, typeof wait === 'number' ? wait : SAVE_WAIT_DEFAULT_SECONDS)
  let view: CollectView
  try {
    view = await tools.run(projectId, paths, threadId, seconds * 1000)
  } catch (error) {
    if (error instanceof CollectError) return errorResult(error.message)
    throw error
  }
  const nothing = view.ended && view.items.every((item) => item.state === 'refused')
  return withSubject<CallToolResult>(
    { content: [{ type: 'text', text: savedText(view) }], isError: nothing },
    namesSubject(view.items.map((item) => path.posix.basename(item.path))),
  )
}
