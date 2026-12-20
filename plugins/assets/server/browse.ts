import { lstat, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { copyOf, expandHostHome, hostPlatform, notAbsolutePath, resolveHostPath } from '@dfs/contracts'
import type { BrowseResponse } from '../shared/api.ts'
import { browseCopy } from './copy/browse.ts'
import { importerCopy } from './copy/importer.ts'
import { scanDirectory } from './importer.ts'

export function expandHome(input: string, home = homedir()) {
  return expandHostHome(input.trim(), home, hostPlatform())
}

export async function browseDirectory(input: string, home = homedir(), signal?: AbortSignal): Promise<BrowseResponse> {
  const dir = resolveHostPath(input || '~', home, hostPlatform())
  if (!dir) return { ok: false, error: notAbsolutePath(hostPlatform()) }
  try {
    const info = await lstat(dir)
    if (info.isSymbolicLink()) return { ok: false, error: copyOf(importerCopy).symlinkSkipped }
    if (!info.isDirectory()) return { ok: false, error: copyOf(browseCopy).notDir(dir) }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') return { ok: false, error: copyOf(browseCopy).dirMissing(dir) }
    return { ok: false, error: copyOf(browseCopy).dirReadFailed(code ?? copyOf(browseCopy).unknownReason, dir) }
  }
  const root = await realpath(dir)
  const { files, skipped, more } = await scanDirectory(root, undefined, undefined, signal)
  return { ok: true, dir: root, files: files.map(({ rel, size }) => ({ rel, size })), skipped, more }
}
