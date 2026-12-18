import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { ViteDevServer } from 'vite'
import { SOURCE_BUILD } from '../shared/edition.ts'

declare const __DFS_DEVELOPMENT__: boolean | undefined

const developmentBuild = typeof __DFS_DEVELOPMENT__ !== 'undefined' && __DFS_DEVELOPMENT__ === true

export function sourceDigest(root: string, dirs: string[]) {
  const hash = createHash('sha256')
  const visit = (path: string) => {
    const stat = lstatSync(path)
    if (stat.isDirectory()) {
      for (const name of readdirSync(path).sort()) {
        if (!name.startsWith('.') && name !== 'node_modules') visit(join(path, name))
      }
    } else if (stat.isFile() && !path.endsWith('.test.ts')) {
      hash.update(relative(root, path)).update('\0').update(String(stat.size)).update('\0').update(readFileSync(path))
    }
  }
  for (const dir of dirs) visit(join(root, dir))
  return hash.digest('hex').slice(0, 12)
}

export function sourceProjects(root: string) {
  return [
    'console',
    ...readdirSync(join(root, 'plugins'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => join('plugins', entry.name))
      .sort(),
  ]
}

let uiVersion: (() => string) | undefined

export function watchDevelopmentUi(watcher: Pick<ViteDevServer['watcher'], 'add' | 'on'>, root: string) {
  if (
    !SOURCE_BUILD ||
    process.platform !== 'linux' ||
    !process.env.DFS_CONSOLE_ISOLATED_HOST ||
    process.env.DFS_CONSOLE_DEV !== '1'
  )
    return
  const dirs = [
    'packages/ui/src',
    'packages/contracts/src',
    ...sourceProjects(root).flatMap((project) => [join(project, 'web'), join(project, 'shared')]),
  ].filter((dir) => lstatSync(join(root, dir), { throwIfNoEntry: false })?.isDirectory())
  const paths = dirs.map((dir) => join(root, dir))
  let digest: string | undefined
  watcher.add(paths)
  watcher.on('all', (_, file) => {
    if (paths.some((dir) => file === dir || file.startsWith(`${dir}/`))) digest = undefined
  })
  uiVersion = () => {
    try {
      digest ??= sourceDigest(root, dirs)
      return digest
    } catch {
      return 'unknown'
    }
  }
}

export function developmentVersion() {
  if (!SOURCE_BUILD && !developmentBuild) return undefined
  const version = process.env.DFS_CONSOLE_DEV_VERSION
  if (!version || !/^[\w.+-]{1,96}$/.test(version)) return undefined
  return uiVersion ? `${version}.ui-${uiVersion()}` : version
}
