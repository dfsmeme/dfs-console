import { constants } from 'node:fs'
import { chmod, cp, lstat, readdir, rm, symlink } from 'node:fs/promises'
import path from 'node:path'
import { RENDER_OUT_DIR } from '../../shared/renders.ts'

const SKIPPED = new Set(['node_modules', '.git', RENDER_OUT_DIR, 'renders'])

async function walk(dir: string, visit: (file: string, isDir: boolean) => Promise<void>, dirsLast: boolean) {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const file = path.join(dir, entry.name)
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) {
      if (!dirsLast) await visit(file, true)
      await walk(file, visit, dirsLast)
      if (dirsLast) await visit(file, true)
    } else await visit(file, false)
  }
}

export async function makeSnapshot(engineDir: string, dest: string) {
  await cp(engineDir, dest, {
    recursive: true,
    mode: constants.COPYFILE_FICLONE,
    filter: (source) => {
      const relative = path.relative(engineDir, source)
      return !(relative && !relative.includes(path.sep) && SKIPPED.has(relative))
    },
  })
  const modules = path.join(engineDir, 'node_modules')
  const linked = await lstat(modules).then(
    (info) => info.isDirectory() || info.isSymbolicLink(),
    () => false,
  )
  if (linked) await symlink(modules, path.join(dest, 'node_modules'), 'junction')
  await walk(dest, (file, isDir) => chmod(file, isDir ? 0o555 : 0o444), true)
  await chmod(dest, 0o555)
}

export async function removeWork(dir: string) {
  const exists = await lstat(dir).then(
    () => true,
    () => false,
  )
  if (!exists) return
  await chmod(dir, 0o755).catch(() => {})
  await walk(dir, (file, isDir) => chmod(file, isDir ? 0o755 : 0o644).catch(() => {}), false).catch(() => {})
  await rm(dir, { recursive: true, force: true })
}
