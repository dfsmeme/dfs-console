import { type HostPlatform, isAbsoluteHostPath, tildeHostPath } from '@dfs/contracts'

export function platformOfHome(home: string | null): HostPlatform {
  return home && !home.startsWith('/') && isAbsoluteHostPath(home, 'win32') ? 'win32' : 'posix'
}

export function tildePath(path: string, home: string | null) {
  return tildeHostPath(path, home, platformOfHome(home))
}
