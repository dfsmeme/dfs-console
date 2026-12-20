import { join } from 'node:path'
import type { Configuration } from 'electron-builder'
import type { Edition } from '../src/launch.ts'
import { installDesktopCommand } from './desktop-command.ts'
import { MAC_NAME_INFO, writeMacDisplayName } from './mac-name.ts'
import { APP_ID, LINUX_INSTALL_NAME, PRODUCT_NAME } from './stage-plan.ts'

export type TargetPlatform = 'linux' | 'mac' | 'windows'

export const TARGET_PLATFORMS: readonly TargetPlatform[] = ['linux', 'mac', 'windows']

export const ELECTRON_VERSION = '45.4.1'

export const DEB_DEPENDS = [
  'libgtk-3-0',
  'libnotify4',
  'libnss3',
  'libxss1',
  'libxtst6',
  'xdg-utils',
  'libatspi2.0-0',
  'libuuid1',
  'libsecret-1-0',
  'libasound2t64 | libasound2',
  'libatomic1',
]

export const DEB_RECOMMENDS = ['libappindicator3-1', 'fonts-noto-cjk']

export function builderConfig(options: {
  desktopDir: string
  stageDir: string
  edition: Edition
  platform: TargetPlatform
}): Configuration {
  const icon = join(options.desktopDir, 'resources', 'icon.png')
  return {
    appId: APP_ID,
    productName: options.platform === 'linux' ? LINUX_INSTALL_NAME : PRODUCT_NAME,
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
    afterPack: async (context) => {
      installDesktopCommand(context, options.platform, options.edition)
      if (options.platform === 'mac') writeMacDisplayName(context.packager.getResourcesDir(context.appOutDir))
    },
    linux: {
      target: ['AppImage', 'deb'],
      category: 'AudioVideo',
      syncDesktopName: true,
      icon,
      synopsis: '视频生产工作台',
      maintainer: 'DFS Console <noreply@dfs-console.invalid>',
      desktop: { entry: { Name: PRODUCT_NAME } },
    },
    deb: { depends: DEB_DEPENDS, recommends: DEB_RECOMMENDS },
    mac: {
      target: ['dmg'],
      category: 'public.app-category.video',
      icon,
      identity: '-',
      hardenedRuntime: false,
      gatekeeperAssess: false,
      extendInfo: {
        ...MAC_NAME_INFO,
        NSLocalNetworkUsageDescription: '连接同一个家里网络里另一台电脑上的工作台（内网直连），或者让这样的电脑连进来',
      },
    },
    dmg: { sign: false },
    win: {
      target: ['nsis'],
      icon,
      executableName: 'dfs-console',
      signAndEditExecutable: true,
    },
    nsis: {
      oneClick: true,
      perMachine: false,
      allowElevation: false,
      runAfterFinish: true,
      createStartMenuShortcut: true,
      createDesktopShortcut: true,
      shortcutName: PRODUCT_NAME,
      uninstallDisplayName: PRODUCT_NAME,
      deleteAppDataOnUninstall: false,
      artifactName: `dfs-console-\${version}-${options.edition}-\${arch}.\${ext}`,
    },
  }
}
