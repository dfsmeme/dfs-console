import { chmodSync, lstatSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const TOOL_CACHES = /^(node-compile-cache|v8-compile-cache-\d+|tsx-\d+|jiti)$/

function forceRemove(path: string) {
  try {
    rmSync(path, { recursive: true, force: true })
  } catch {
    unlock(path)
    rmSync(path, { recursive: true, force: true })
  }
}

function unlock(path: string) {
  let stat: ReturnType<typeof lstatSync>
  try {
    stat = lstatSync(path)
  } catch {
    return
  }
  if (!stat.isDirectory()) return
  try {
    chmodSync(path, 0o700)
  } catch {}
  let names: string[] = []
  try {
    names = readdirSync(path)
  } catch {}
  for (const name of names) unlock(join(path, name))
}

function leftovers(dir: string) {
  return readdirSync(dir).filter((name) => !TOOL_CACHES.test(name))
}

export default function setup() {
  const base = tmpdir()
  const run = mkdtempSync(join(base, 'dfs-test-run-'))
  process.env.TMPDIR = run
  return () => {
    process.env.TMPDIR = base
    const left = leftovers(run)
    forceRemove(run)
    if (left.length) {
      throw new Error(
        `测试跑完临时目录里还剩 ${left.length} 项没删（已代为删除）：\n${left.map((n) => `  ${n}`).join('\n')}`,
      )
    }
  }
}
