import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { ToolFileWrite } from '@dfs/contracts'
import { writeAtomically } from './atomic-write.ts'

export const GITIGNORE_FILE = '.gitignore'
export const BLOCK_START =
  '# >>> dfs \u7d20\u6750\u6e05\u5355\uff1a.dfs/assets.json \u91cc\u7684\u6587\u4ef6\u4ece\u7d20\u6750\u5e93\u62c9\u5230\u672c\u673a\uff0c\u4e0d\u8fdb git\uff08\u8fd9\u4e00\u6bb5\u7531\u526a\u8f91\u6309\u6e05\u5355\u6539\u5199\uff0c\u522b\u624b\u6539\uff09'
export const BLOCK_END = '# <<< dfs \u7d20\u6750\u6e05\u5355'

const START_MARK = '# >>> dfs \u7d20\u6750\u6e05\u5355'

export function ignorePattern(repoPath: string) {
  const escaped = repoPath.replace(/[\\*?[\]!#]/g, (char) => `\\${char}`).replace(/ $/, '\\ ')
  return `/${escaped}`
}

function blockOf(paths: readonly string[]) {
  return [BLOCK_START, ...[...new Set(paths)].sort().map(ignorePattern), BLOCK_END]
}

export function withAssetBlock(text: string | null, paths: readonly string[]): string | null {
  const lines = text === null ? [] : text.split('\n')
  const start = lines.findIndex((line) => line.startsWith(START_MARK))
  const end = start < 0 ? -1 : lines.findIndex((line, index) => index > start && line.trim() === BLOCK_END)
  const block = paths.length ? blockOf(paths) : []
  let next: string[]
  if (start >= 0) {
    const stop = end < 0 ? start + 1 : end + 1
    const before = lines.slice(0, start)
    const after = lines.slice(stop)
    if (!block.length && before.at(-1) === '') before.pop()
    next = [...before, ...block, ...after]
  } else {
    if (!block.length) return null
    const kept = [...lines]
    while (kept.length && kept.at(-1) === '') kept.pop()
    next = kept.length ? [...kept, '', ...block, ''] : [...block, '']
  }
  const result = next.join('\n')
  return result === text ? null : result
}

export async function syncAssetGitignore(repoDir: string, paths: readonly string[], files?: ToolFileWrite[]) {
  const file = path.join(repoDir, GITIGNORE_FILE)
  const text = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  const next = withAssetBlock(text, paths)
  if (next === null) return false
  await writeAtomically(file, next, files && { path: GITIGNORE_FILE, files })
  return true
}
