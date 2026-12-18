import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { access, chmod, copyFile, mkdir, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { ASSET_FILE_TOOL, assetThreadFilesDir, copyOf } from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { assetFileText } from './agent-text/asset-file.ts'
import { toolTitlesCopy } from './copy/tool-titles.ts'

const say = () => agentCopy(assetFileText)

export interface AssetFileSource {
  record(id: string): { id: string; name: string; source: string } | null
  cacheDir: string
}

export function assetFileTool(): Tool {
  return {
    name: ASSET_FILE_TOOL,
    title: copyOf(toolTitlesCopy).assetFile,
    description: say().description,
    inputSchema: {
      type: 'object',
      properties: { asset_id: { type: 'string', description: say().assetId } },
      required: ['asset_id'],
      additionalProperties: false,
    },
    annotations: {
      title: copyOf(toolTitlesCopy).assetFile,
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }
}

function errorResult(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

const NAME_BYTES = 200
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i

function clipBytes(text: string, limit: number) {
  let out = ''
  for (const char of text) {
    if (Buffer.byteLength(out + char) > limit) break
    out += char
  }
  return out
}

export function safeFileName(name: string, id: string) {
  const cleaned = [...name]
    .map((char) => (char.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(char) ? '_' : char))
    .join('')
    .replace(/^[.\s]+|[.\s]+$/g, '')
  const ext = path.extname(cleaned)
  const keptExt = Buffer.byteLength(ext) <= 20 ? ext : ''
  const stem = clipBytes(cleaned.slice(0, cleaned.length - keptExt.length), NAME_BYTES - Buffer.byteLength(keptExt))
  if (!stem) return id + keptExt
  return `${RESERVED.test(stem.split('.')[0] ?? '') ? '_' : ''}${stem}${keptExt}`
}

async function fill(source: string, part: string) {
  try {
    await copyFile(source, part, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE_FORCE)
    return
  } catch {
    await rm(part, { force: true })
  }
  await copyFile(source, part, constants.COPYFILE_EXCL)
}

async function place(source: string, target: string) {
  const part = `${target}.${randomUUID()}.part`
  try {
    await fill(source, part)
    await chmod(part, 0o444)
    await rm(target, { force: true })
    await rename(part, target)
  } catch (error) {
    await rm(part, { force: true })
    throw error
  }
}

export async function placeAssetFile(files: AssetFileSource, id: string, threadId: string | null) {
  const record = files.record(id)
  if (!record) return { ok: false as const, error: say().missing(id) }
  const dir = threadId ? assetThreadFilesDir(files.cacheDir, threadId, path.join) : null
  if (!dir) return { ok: false as const, error: say().noThread }
  const unreadable = await access(record.source, constants.R_OK).then(
    () => null,
    (error: NodeJS.ErrnoException) => error.code ?? error.message,
  )
  if (unreadable) return { ok: false as const, error: say().unreadable(record.name, unreadable) }
  const target = path.join(dir, record.id, safeFileName(record.name, record.id))
  try {
    const [have, original] = await Promise.all([stat(target).catch(() => null), stat(record.source)])
    if (!have || have.size !== original.size) {
      await mkdir(path.dirname(target), { recursive: true })
      await place(record.source, target)
    }
    return { ok: true as const, file: target, name: record.name }
  } catch (error) {
    return { ok: false as const, error: say().failed(record.name, (error as Error).message) }
  }
}

export async function callAssetFile(
  files: AssetFileSource,
  fields: Record<string, unknown>,
  threadId: string | null,
): Promise<CallToolResult> {
  if (typeof fields.asset_id !== 'string' || !fields.asset_id.trim()) return errorResult(say().needId)
  const placed = await placeAssetFile(files, fields.asset_id.trim(), threadId)
  if (!placed.ok) return errorResult(placed.error)
  return { content: [{ type: 'text', text: say().done(placed.name, placed.file) }] }
}
