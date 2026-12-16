export const WRAPPER_SCRIPT = `#!/bin/sh
set -e
here=$(dirname "$(readlink -f "$0")")
root=$(cd "$here/.." && pwd)
exec "$root/node/bin/node" "$root/app/console/dist-personal/service.js" "$@"
`

export function nodeDistName(nodeVersion: string) {
  return `node-${nodeVersion}-linux-x64`
}

export function parseShasums(text: string) {
  const sums = new Map<string, string>()
  for (const line of text.split('\n')) {
    const match = /^([0-9a-f]{64})\s+\*?(\S+)$/.exec(line.trim())
    if (match) sums.set(match[2], match[1])
  }
  return sums
}

function stamp(date: Date) {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z')
}

export function serverBuildId(builtAt: Date, commit: string, dirty: boolean) {
  return `${stamp(builtAt)}.${commit}${dirty ? '.dirty' : ''}`
}

export function serverPackageName(version: string, build: string) {
  return `dfs-console-server-${version}+${build}`
}

export function serverVersionInfo(options: {
  version: string
  build: string
  commit: string
  builtAt: Date
  node: string
}) {
  return {
    name: 'dfs-console-server',
    version: options.version,
    build: options.build,
    edition: 'personal',
    commit: options.commit,
    builtAt: options.builtAt.toISOString(),
    node: options.node,
    platform: 'linux',
    arch: 'x64',
  }
}
