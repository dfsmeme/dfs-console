import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

export const MAX_GENERATED_BYTES = 32 * 1024 * 1024

export function generatedArtifact(home: string, thread: string, id: string, savedPath: unknown) {
  if (!/^[a-zA-Z0-9_-]+$/.test(thread) || !/^[a-zA-Z0-9_-]+$/.test(id)) return null
  try {
    const folder = join(realpathSync(home), 'generated_images', thread)
    const file = join(folder, id)
    if (savedPath !== `${file}.png` && savedPath !== `${file}.gif`) return null
    const before = lstatSync(savedPath)
    if (!before.isFile() || before.nlink !== 1 || realpathSync(savedPath) !== savedPath) return null
    const fd = openSync(savedPath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const stat = fstatSync(fd)
      if (
        !stat.isFile() ||
        stat.nlink !== 1 ||
        stat.dev !== before.dev ||
        stat.ino !== before.ino ||
        stat.size > MAX_GENERATED_BYTES ||
        realpathSync(savedPath) !== savedPath
      )
        return null
      const bytes = Buffer.alloc(stat.size)
      return readSync(fd, bytes) === bytes.length ? bytes : null
    } finally {
      closeSync(fd)
    }
  } catch {
    return null
  }
}
