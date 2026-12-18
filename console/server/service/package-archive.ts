import { execFileSync } from 'node:child_process'
import { createReadStream, createWriteStream, rmSync } from 'node:fs'
import { win32 } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { createZstdDecompress } from 'node:zlib'
import { envValue } from '@dfs/contracts/process'

type Env = Record<string, string | undefined>

export function windowsTar(env: Env = process.env) {
  return win32.join(envValue(env, 'SystemRoot', 'win32') || 'C:\\Windows', 'System32', 'tar.exe')
}

export async function extractPackage(
  file: string,
  dir: string,
  options: { platform?: string; tar?: string; env?: Env } = {},
) {
  const platform = options.platform ?? process.platform
  if (platform === 'linux') {
    execFileSync(options.tar ?? 'tar', ['--zstd', '-xf', file, '-C', dir], { stdio: 'ignore' })
    return
  }
  const plain = `${dir}.tar`
  try {
    await pipeline(createReadStream(file), createZstdDecompress(), createWriteStream(plain, { flags: 'wx' }))
    execFileSync(
      options.tar ?? (platform === 'win32' ? windowsTar(options.env) : '/usr/bin/tar'),
      ['-xf', plain, '-C', dir],
      {
        stdio: 'ignore',
        windowsHide: true,
      },
    )
  } finally {
    rmSync(plain, { force: true })
  }
}
