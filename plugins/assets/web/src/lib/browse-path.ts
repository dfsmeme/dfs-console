import { type HostPlatform, isAbsoluteHostPath, tildeHostPath } from '@dfs/contracts'

export function platformOfPath(path: string | null): HostPlatform {
  return path && !path.startsWith('/') && isAbsoluteHostPath(path, 'win32') ? 'win32' : 'posix'
}

export function tildePath(path: string, home: string | null) {
  return tildeHostPath(path, home, platformOfPath(home ?? path))
}
