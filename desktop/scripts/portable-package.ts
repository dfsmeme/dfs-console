import { execFileSync } from 'node:child_process'
import { readdirSync, readlinkSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, relative, sep } from 'node:path'
import { droppableLink } from './server-package-plan.ts'
import { run } from './stage-server-dir.ts'

export function symlinksIn(dir: string) {
  const found: string[] = []
  const visit = (path: string) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const child = join(path, entry.name)
      if (entry.isSymbolicLink()) found.push(relative(dir, child))
      else if (entry.isDirectory()) visit(child)
    }
  }
  visit(dir)
  return found
}

export function dropWorkspaceLinks(versionDir: string, platformName: string) {
  const appDir = join(versionDir, 'app')
  const dropped = symlinksIn(appDir).filter((link) => {
    const path = join(appDir, link)
    if (!droppableLink(link.split(sep).join('/'), readlinkSync(path))) return false
    rmSync(path)
    return true
  })
  console.log(
    `去掉 ${platformName} 用不上的符号链接（node_modules/.bin 和打进 dist 的 @dfs 工作区包）：${dropped.length} 个`,
  )
  const links = symlinksIn(versionDir)
  if (links.length) throw new Error(`${platformName} 的包里不能有符号链接：\n${links.join('\n')}`)
}

export function tarPlainFiles(options: {
  repoDir: string
  stageRoot: string
  name: string
  archive: string
  platformName: string
}) {
  rmSync(options.archive, { force: true })
  run(
    options.repoDir,
    'tar',
    [
      '--zstd',
      '--owner=0',
      '--group=0',
      '--numeric-owner',
      '--hard-dereference',
      '-cf',
      options.archive,
      '-C',
      options.stageRoot,
      options.name,
    ],
    options.repoDir,
  )
  const special = execFileSync('tar', ['--zstd', '-tvf', options.archive], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  })
    .split('\n')
    .filter((line) => line && line[0] !== '-' && line[0] !== 'd')
  if (special.length)
    throw new Error(`${options.platformName} 的包里只能有普通文件和目录：\n${special.slice(0, 20).join('\n')}`)
}

export async function desktopIcon(desktopDir: string, outDir: string, format: 'ico' | 'icns') {
  const require = createRequire(createRequire(join(desktopDir, 'package.json')).resolve('electron-builder'))
  const { convertIcon } = require('app-builder-lib/out/util/iconConverter.js') as {
    convertIcon: (options: {
      sources: string[]
      fallbackSources: string[]
      roots: string[]
      format: string
      outDir: string
    }) => Promise<{ icons: { file: string }[]; isFallback: boolean }>
  }
  const result = await convertIcon({
    sources: [join(desktopDir, 'resources', 'icon.png')],
    fallbackSources: [],
    roots: [desktopDir],
    format,
    outDir,
  })
  const icon = result.icons[0]?.file
  if (!icon || result.isFallback) throw new Error(`没能从 resources/icon.png 做出 ${format}`)
  return icon
}
