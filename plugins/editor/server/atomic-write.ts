import { createHash, randomBytes } from 'node:crypto'
import { open, readFile, rename, rm } from 'node:fs/promises'
import path from 'node:path'
import type { ToolFileWrite } from '@dfs/contracts'

function digest(bytes: string | Buffer) {
  return createHash('sha256').update(bytes).digest('hex')
}

async function previousDigest(file: string) {
  try {
    return digest(await readFile(file))
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? null : undefined
  }
}

export async function writeAtomically(file: string, text: string, record?: { path: string; files: ToolFileWrite[] }) {
  const temp = path.join(
    path.dirname(file),
    `.${path.basename(file)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`,
  )
  const handle = await open(temp, 'w')
  try {
    await handle.writeFile(text, 'utf8')
    await handle.sync()
  } finally {
    await handle.close()
  }
  const before = record ? await previousDigest(file) : undefined
  try {
    await rename(temp, file)
  } catch (error) {
    await rm(temp, { force: true })
    throw error
  }
  if (record && before !== undefined) record.files.push({ path: record.path, before, after: digest(text) })
}
