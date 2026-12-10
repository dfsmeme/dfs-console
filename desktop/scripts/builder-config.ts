import { join } from 'node:path'
import type { Configuration } from 'electron-builder'
import type { Edition } from '../src/launch.ts'
import { APP_ID, PRODUCT_NAME } from './stage-plan.ts'

export type TargetPlatform = 'linux' | 'mac'

export const ELECTRON_VERSION = '45.4.1'

export function builderConfig(options: { desktopDir: string; stageDir: string; edition: Edition }): Configuration {
  const icon = join(options.desktopDir, 'resources', 'icon.png')
  return {
    appId: APP_ID,
    productName: PRODUCT_NAME,
    executableName: 'dfs-console',
    artifactName: `dfs-console-\${version}-${options.edition}-\${arch}.\${ext}`,
    electronVersion: ELECTRON_VERSION,
    directories: {
      app: join(options.stageDir, 'app'),
      output: join(options.desktopDir, 'out', options.edition),
      buildResources: join(options.desktopDir, 'resources'),
    },
    asar: true,
    npmRebuild: false,
    nodeGypRebuild: false,
    buildDependenciesFromSource: false,
    extraResources: [{ from: options.stageDir, to: '.', filter: ['server/**'] }],
    linux: {
      target: ['AppImage', 'deb'],
      category: 'AudioVideo',
      syncDesktopName: true,
      icon,
      synopsis: '视频生产工作台',
      maintainer: 'DFS Console <noreply@dfs-console.invalid>',
    },
    mac: {
      target: ['dmg'],
      category: 'public.app-category.video',
      icon,
      identity: '-',
      hardenedRuntime: false,
      gatekeeperAssess: false,
      extendInfo: {
        NSLocalNetworkUsageDescription: '连接同一个家里网络里另一台电脑上的工作台（内网直连），或者让这样的电脑连进来',
      },
    },
    dmg: { sign: false },
  }
}
