import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { parse } from 'smol-toml'
import { z } from 'zod'

export const httpsPort = z.number().int().min(1).max(65535)
const entry = z.object({ port: httpsPort })
const registry = z.strictObject({
  project: z
    .array(
      z.object({
        name: z.string(),
        range: z.tuple([httpsPort, httpsPort]).optional(),
        ports: z.array(entry).default([]),
      }),
    )
    .default([]),
  reserved: z.array(entry).default([]),
})

export function registeredPorts(text: string) {
  const { project, reserved } = registry.parse(parse(text))
  const blocked = new Set(reserved.map((item) => item.port))
  const preferred: number[] = []
  for (const item of project) {
    const ours = item.name === 'dfs-console'
    for (const { port } of item.ports) if (!ours || port !== 443) blocked.add(port)
    if (!item.range) continue
    const [start, end] = item.range
    if (end < start) throw new Error('Invalid port range')
    for (let number = start; number <= end; number++) {
      if (ours) preferred.push(number)
      else blocked.add(number)
    }
  }
  return { blocked, preferred }
}

export function listeners(text: string, platform: NodeJS.Platform) {
  const ports = new Set<number>()
  for (const line of text.trim().split(/\r?\n/)) {
    const fields = line.trim().split(/\s+/)
    if (platform !== 'linux' && !fields.includes(platform === 'win32' ? 'LISTENING' : 'LISTEN')) continue
    const local = fields[platform === 'win32' ? 1 : 3]
    const match = local?.match(/[.:](\d+)$/)
    if (!match || (platform === 'linux' && fields[0] !== 'LISTEN')) return null
    ports.add(Number(match[1]))
  }
  return ports.size ? ports : null
}

export async function localPorts() {
  try {
    const file = join(homedir(), '.config', 'ports.toml')
    const text = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return ''
      throw error
    })
    const { blocked, preferred } = registeredPorts(text)
    const platform = process.platform
    const [command, ...args] =
      platform === 'linux'
        ? ['ss', '-Hltn']
        : platform === 'darwin'
          ? ['/usr/sbin/netstat', '-an', '-p', 'tcp']
          : ['netstat', '-an', '-p', 'tcp']
    const { stdout } = await promisify(execFile)(command, args, { timeout: 3000, windowsHide: true })
    const taken = listeners(stdout, platform)
    if (!taken) return null
    for (const number of taken) blocked.add(number)
    return { blocked, preferred }
  } catch {
    return null
  }
}
