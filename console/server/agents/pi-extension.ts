import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PI_APPROVAL_TITLE, PI_PERMISSION_ENV, PI_TOOLS_ENV } from './pi-mapping.ts'

export const PI_EXTENSION_FILE = 'dfs-console.js'

export const PI_EXTENSION_SOURCE = String.raw`import { lstat, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const KEPT = Symbol.for('dfs-console.pi')
const TOOLS_ENV = ${JSON.stringify(PI_TOOLS_ENV)}
const PERMISSION_ENV = ${JSON.stringify(PI_PERMISSION_ENV)}
const APPROVAL_TITLE = ${JSON.stringify(PI_APPROVAL_TITLE)}
const READ_ONLY = new Set(['read', 'grep', 'find', 'ls'])
const EDITS = new Set(['edit', 'write'])
const UNICODE_SPACES = /[  -   \u3000]/g

function inside(root, target) {
  return target.startsWith(root.endsWith(sep) ? root : root + sep)
}

function targetPath(input, cwd) {
  if (!input || typeof input.path !== 'string') return null
  let path = input.path.replace(UNICODE_SPACES, ' ')
  if (path.startsWith('@')) path = path.slice(1)
  if (path === '~') path = homedir()
  else if (path.startsWith('~/')) path = join(homedir(), path.slice(2))
  if (path.startsWith('file://')) path = fileURLToPath(path)
  if (!path || path.includes('\0')) return null
  return isAbsolute(path) ? resolve(path) : resolve(cwd, path)
}

async function workspaceEdit(toolName, input, cwd) {
  try {
    if (typeof cwd !== 'string' || !isAbsolute(cwd)) return false
    const target = targetPath(input, cwd)
    if (!target) return false
    const root = await realpath(cwd)
    let candidate = target
    for (;;) {
      const real = await realpath(candidate).catch((error) => {
        if (error && error.code === 'ENOENT') return null
        throw error
      })
      if (real) {
        if (candidate === target) {
          if (!inside(root, real)) return false
          const file = await stat(real)
          return file.isFile() && file.nlink === 1
        }
        return (real === root || inside(root, real)) && (await stat(real)).isDirectory()
      }
      if (toolName !== 'write' && candidate === target) return false
      const exists = await lstat(candidate).then(
        () => true,
        () => false,
      )
      const parent = dirname(candidate)
      if (exists || parent === candidate) return false
      candidate = parent
    }
  } catch {
    return false
  }
}

function prefix(server) {
  return 'mcp__' + server.replace(/[^A-Za-z0-9_]/g, '_') + '__'
}

export default function dfsConsole(pi) {
  globalThis[KEPT] ??= { tools: process.env[TOOLS_ENV], permission: process.env[PERMISSION_ENV] }
  delete process.env[TOOLS_ENV]
  delete process.env[PERMISSION_ENV]
  const kept = globalThis[KEPT]
  let servers = {}
  try {
    servers = kept.tools ? JSON.parse(kept.tools) : {}
  } catch {
    servers = {}
  }
  const prefixes = Object.keys(servers).map(prefix)
  if (typeof pi.registerMcpServer === 'function') {
    for (const [name, config] of Object.entries(servers)) {
      try {
        pi.registerMcpServer(name, { ...config, exposure: 'direct' })
      } catch (error) {
        console.error('dfs-console could not add the tools of ' + name + ':', error)
      }
    }
  }
  const mode =
    kept.permission === 'auto-accept-edits' || kept.permission === 'full-access' ? kept.permission : 'supervised'
  const builtin = (name) =>
    (typeof pi.getAllTools === 'function' ? pi.getAllTools() : []).some(
      (tool) => tool.name === name && tool.sourceInfo && tool.sourceInfo.source === 'builtin',
    )
  pi.on('tool_call', async (event, ctx) => {
    if (mode === 'full-access') return undefined
    const name = event.toolName
    if (READ_ONLY.has(name) && builtin(name)) return undefined
    if (prefixes.some((start) => name.startsWith(start)) && builtin(name)) return undefined
    if (mode === 'auto-accept-edits' && EDITS.has(name) && builtin(name) && (await workspaceEdit(name, event.input, ctx.cwd))) {
      return undefined
    }
    const payload = JSON.stringify({ toolCallId: event.toolCallId, toolName: name, input: event.input, cwd: ctx.cwd })
    const value = await ctx.ui.input(APPROVAL_TITLE, payload, { signal: ctx.signal })
    let answer = {}
    try {
      answer = JSON.parse(value ?? '{}') ?? {}
    } catch {
      answer = {}
    }
    if (answer.decision === 'accept') return undefined
    if (answer.decision === 'decline') {
      return {
        block: true,
        reason: answer.feedback
          ? 'The user declined this tool call and said:\n' + answer.feedback
          : 'The user declined this tool call.',
      }
    }
    return { block: true, reason: 'The user stopped this turn.', terminate: true }
  })
}
`

export function materializePiExtension(dir: string) {
  mkdirSync(dir, { recursive: true })
  const dest = join(dir, PI_EXTENSION_FILE)
  let existing = ''
  try {
    existing = readFileSync(dest, 'utf8')
  } catch {}
  if (existing === PI_EXTENSION_SOURCE) return dest
  const staging = mkdtempSync(join(dir, '.staging-'))
  try {
    const file = join(staging, PI_EXTENSION_FILE)
    writeFileSync(file, PI_EXTENSION_SOURCE, { mode: 0o644 })
    renameSync(file, dest)
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
  return dest
}

export function materializePiInstructions(dir: string, name: string, text: string) {
  mkdirSync(dir, { recursive: true })
  const dest = join(dir, name)
  let existing: string | null = null
  try {
    existing = readFileSync(dest, 'utf8')
  } catch {}
  if (existing === text) return dest
  const staging = mkdtempSync(join(dir, '.staging-'))
  try {
    const file = join(staging, name)
    writeFileSync(file, text, { mode: 0o600 })
    renameSync(file, dest)
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
  return dest
}
