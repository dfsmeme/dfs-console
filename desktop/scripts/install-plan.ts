import { join } from 'node:path'
import { compareVersions, parseVersion } from '@dfs/updater/version'
import { PRODUCT_NAME } from './stage-plan.ts'

export const BUILD_DIR = '.cache/dfs-console-build'

export const MAC_APP = '/Applications/dfs-console.app'

export function alive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export function shellQuote(text: string) {
  return `'${text.replaceAll("'", `'\\''`)}'`
}

export function mainVersion(options: { packaged: string; published: string | null; commit: string; at: Date }) {
  const packaged = parseVersion(options.packaged)
  if (!packaged) throw new Error(`版本号看不懂：${options.packaged}`)
  const unpublished = !options.published || compareVersions(options.packaged, options.published) > 0
  const [major, minor, patch] = unpublished ? packaged.parts : (parseVersion(options.published ?? '')?.parts ?? [])
  const next = [major, minor, unpublished ? patch : Number(patch) + 1].join('.')
  const stamp = options.at.toISOString().replace(/\D/g, '').slice(0, 12)
  return `${next}-main.${stamp}.g${options.commit.slice(0, 8)}`
}

export function packageName(version: string, platform: string, arch: string) {
  const linux = arch === 'x64' ? 'x86_64' : arch
  return `dfs-console-${version}-personal-${platform === 'darwin' ? `${arch}.dmg` : `${linux}.AppImage`}`
}

export function linuxPaths(home: string, dataHome = join(home, '.local', 'share')) {
  return {
    app: join(home, 'Applications', 'dfs-console.AppImage'),
    entry: join(dataHome, 'applications', 'dfs-console.desktop'),
    icon: join(dataHome, 'icons', 'hicolor', '512x512', 'apps', 'dfs-console.png'),
    command: join(home, '.local', 'bin', 'dfs-console'),
  }
}

export function desktopEntry(app: string) {
  return [
    '[Desktop Entry]',
    'Type=Application',
    `Name=${PRODUCT_NAME}`,
    'Comment=Video production console',
    'Comment[zh_CN]=视频生产工作台',
    `Exec="${app}"`,
    `TryExec=${app}`,
    'Icon=dfs-console',
    'Terminal=false',
    'StartupWMClass=dfs-console',
    'Categories=AudioVideo;',
    'Actions=quit;',
    '',
    '[Desktop Action quit]',
    'Name=Quit',
    'Name[zh_CN]=退出',
    `Exec="${app}" --quit`,
    '',
  ].join('\n')
}
