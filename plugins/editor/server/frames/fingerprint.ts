import { createHash } from 'node:crypto'
import type { Dirent } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { isSkippedSegment, SOURCE_EXTENSION } from '../watch.ts'

export const BUNDLED_ASSET_EXTENSION =
  /\.(png|svg|jpe?g|jxl|webp|gif|bmp|webm|mp4|mov|mp3|m4a|wav|aac|woff2?|otf|ttf|eot|css)$/i

export function affectsBundle(name: string) {
  return !name.startsWith('.') && (SOURCE_EXTENSION.test(name) || BUNDLED_ASSET_EXTENSION.test(name))
}

async function collect(dir: string, root: string, skipped: Set<string>, out: string[]) {
  let entries: Dirent[]
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  await Promise.all(
    entries.map(async (entry) => {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (isSkippedSegment(entry.name) || skipped.has(full)) return
        await collect(full, root, skipped, out)
        return
      }
      if (!affectsBundle(entry.name)) return
      try {
        const info = await stat(full)
        if (info.isFile()) out.push(`${path.relative(root, full)}\0${info.size}\0${info.mtimeMs}`)
      } catch {}
    }),
  )
}

export async function sourceFingerprint(remotionDir: string, skipDirs: readonly string[]) {
  const entries: string[] = []
  await collect(remotionDir, remotionDir, new Set(skipDirs.map((dir) => path.resolve(dir))), entries)
  entries.sort()
  return createHash('sha256').update(entries.join('\n')).digest('hex')
}
