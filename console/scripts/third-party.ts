import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import type { ThirdPartyFile, ThirdPartyPackage } from '../shared/api.ts'

export const THIRD_PARTY_FILE = 'third-party.json'

const DEV_ONLY = new Set(['tsx', 'shadcn'])

const REMOTION_PACKAGE = /^(remotion|@remotion\/.+)$/

const UNUSED_PACKAGES = [/^@anthropic-ai\/claude-agent-sdk-/]

interface Manifest {
  name?: string
  version?: string
  license?: unknown
  licenses?: unknown
  homepage?: unknown
  repository?: unknown
  dependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  peerDependenciesMeta?: Record<string, { optional?: boolean }>
}

function readManifest(dir: string): Manifest | null {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest
  } catch {
    return null
  }
}

const LICENSE_FILES = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license', 'license.md', 'LICENCE', 'COPYING']

const LICENSE_TEXTS: [RegExp, string][] = [
  [/Apache License\s+Version 2\.0/i, 'Apache-2.0'],
  [/^\s*MIT License|Permission is hereby granted, free of charge/i, 'MIT'],
  [/ISC License|Permission to use, copy, modify, and\/or distribute this software for any purpose/i, 'ISC'],
  [/BSD 3-Clause|Neither the name of/i, 'BSD-3-Clause'],
  [/BSD 2-Clause|Redistribution and use in source and binary forms/i, 'BSD-2-Clause'],
]

function licenseFromFile(dir: string) {
  for (const name of LICENSE_FILES) {
    let text: string
    try {
      text = readFileSync(join(dir, name), 'utf8').slice(0, 4000)
    } catch {
      continue
    }
    return LICENSE_TEXTS.find(([pattern]) => pattern.test(text))?.[1] ?? `见 ${name}`
  }
  return null
}

function licenseOf(manifest: Manifest, dir: string) {
  const { license, licenses } = manifest
  if (typeof license === 'string' && license.trim()) return license.trim()
  if (license && typeof license === 'object' && 'type' in license && typeof license.type === 'string') {
    return license.type
  }
  if (Array.isArray(licenses)) {
    const types = licenses
      .map((entry) => (entry && typeof entry === 'object' && 'type' in entry ? entry.type : entry))
      .filter((type): type is string => typeof type === 'string')
    if (types.length) return types.length > 1 ? `(${types.join(' OR ')})` : types[0]
  }
  return licenseFromFile(dir)
}

function linkOf(manifest: Manifest, name: string) {
  const { homepage, repository } = manifest
  if (typeof homepage === 'string' && /^https?:\/\//.test(homepage)) return homepage
  const url =
    typeof repository === 'string'
      ? repository
      : repository && typeof repository === 'object' && 'url' in repository && typeof repository.url === 'string'
        ? repository.url
        : null
  if (url) {
    const github = /^(?:github:)?([\w.-]+\/[\w.-]+)$/.exec(url)
    if (github) return `https://github.com/${github[1]}`
    const cleaned = url
      .replace(/^git\+/, '')
      .replace(/^git:\/\//, 'https://')
      .replace(/\.git$/, '')
    if (/^https?:\/\//.test(cleaned)) return cleaned
    const ssh = /^(?:ssh:\/\/)?git@([^:/]+)[:/](.+)$/.exec(cleaned)
    if (ssh) return `https://${ssh[1]}/${ssh[2]}`
  }
  return `https://www.npmjs.com/package/${name}`
}

function toPackage(manifest: Manifest, dir: string): ThirdPartyPackage | null {
  if (!manifest.name || !manifest.version) return null
  return {
    name: manifest.name,
    version: manifest.version,
    license: licenseOf(manifest, dir),
    url: linkOf(manifest, manifest.name),
  }
}

function sorted(found: Map<string, ThirdPartyPackage>) {
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
}

function skipped(name: string, release: boolean) {
  return (
    name.startsWith('@dfs/') ||
    DEV_ONLY.has(name) ||
    UNUSED_PACKAGES.some((pattern) => pattern.test(name)) ||
    (release && REMOTION_PACKAGE.test(name))
  )
}

function resolvePackage(from: string, name: string) {
  let dir = from
  while (true) {
    const candidate = join(dir, 'node_modules', name)
    if (existsSync(join(candidate, 'package.json'))) return realpathSync(candidate)
    const parent = dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

export function workspaceProjects(repoDir: string) {
  const plugins = join(repoDir, 'plugins')
  return [
    join(repoDir, 'console'),
    join(repoDir, 'packages', 'contracts'),
    join(repoDir, 'packages', 'ui'),
    join(repoDir, 'packages', 'plugin-server'),
    ...readdirSync(plugins)
      .filter((id) => existsSync(join(plugins, id, 'manifest.json')))
      .map((id) => join(plugins, id)),
  ]
}

export function workspacePackages(projects: string[], release: boolean) {
  const found = new Map<string, ThirdPartyPackage>()
  const visited = new Set<string>()
  const visit = (dir: string, names: string[]) => {
    for (const name of names) {
      if (skipped(name, release)) continue
      const resolved = resolvePackage(dir, name)
      if (!resolved || visited.has(resolved)) continue
      visited.add(resolved)
      const manifest = readManifest(resolved)
      if (!manifest) continue
      const entry = toPackage(manifest, resolved)
      if (entry) found.set(`${entry.name}@${entry.version}`, entry)
      const optionalPeers = manifest.peerDependenciesMeta ?? {}
      visit(resolved, [
        ...Object.keys(manifest.dependencies ?? {}),
        ...Object.keys(manifest.optionalDependencies ?? {}),
        ...Object.keys(manifest.peerDependencies ?? {}).filter((peer) => !optionalPeers[peer]?.optional),
      ])
    }
  }
  for (const project of projects) {
    const manifest = readManifest(project)
    if (manifest) visit(realpathSync(project), Object.keys(manifest.dependencies ?? {}))
  }
  return sorted(found)
}

export function installedPackages(nodeModules: string) {
  const found = new Map<string, ThirdPartyPackage>()
  const walk = (dir: string) => {
    let names: string[]
    try {
      names = readdirSync(dir)
    } catch {
      return
    }
    for (const name of names) {
      if (name.startsWith('.')) continue
      const packages = name.startsWith('@')
        ? readdirSync(join(dir, name)).map((inner) => join(dir, name, inner))
        : [join(dir, name)]
      for (const packageDir of packages) {
        const manifest = readManifest(packageDir)
        const entry = manifest && toPackage(manifest, packageDir)
        if (entry && !entry.name.startsWith('@dfs/')) found.set(`${entry.name}@${entry.version}`, entry)
        walk(join(packageDir, 'node_modules'))
      }
    }
  }
  walk(nodeModules)
  return sorted(found)
}

export function remotionPackages(packages: ThirdPartyPackage[]) {
  return packages.filter((entry) => REMOTION_PACKAGE.test(entry.name))
}

export function thirdPartyFile(options: {
  version: string
  release: boolean
  source: ThirdPartyFile['source']
  packages: ThirdPartyPackage[]
}): ThirdPartyFile {
  if (options.release) {
    const leftovers = remotionPackages(options.packages)
    if (leftovers.length) {
      throw new Error(`发布版的第三方列表里有 Remotion：${leftovers.map((entry) => entry.name).join('、')}`)
    }
  }
  return {
    version: options.version,
    edition: options.release ? 'release' : 'personal',
    source: options.source,
    packages: options.packages,
  }
}

export function electronVersion(repoDir: string) {
  const installed = readManifest(join(repoDir, 'desktop', 'node_modules', 'electron'))?.version
  if (installed) return installed
  const declared = (readManifest(join(repoDir, 'desktop')) as { devDependencies?: Record<string, string> } | null)
    ?.devDependencies?.electron
  return declared?.replace(/^[~^]/, '') ?? null
}

const NOTICED = [
  {
    name: 'GSAP',
    en: 'The styles plugin ships GSAP unmodified, with its copyright notices, for its effect previews; video projects install their own GSAP from npm. Used under the Webflow GSAP Standard License, which is not covered by or sublicensed under the MIT License of this project: free, including commercial use; do not remove its copyright notices; do not use it in no-code visual animation tools that compete with Webflow.',
    zh: '风格插件的效果预览随程序带着 GSAP（原样带，保留它的版权声明），视频项目里的 GSAP 由项目自己从 npm 装。按 Webflow 的 GSAP 标准许可使用，不算进本项目的 MIT，也不随 MIT 再授权。',
    links: ['https://gsap.com/community/standard-license/'],
  },
  {
    name: 'SenseVoice-Small',
    en: 'The speech recognition model for transcripts is SenseVoice-Small by Alibaba FunAudioLLM. It is not bundled: the console downloads it on the user’s computer from the sherpa-onnx releases the first time they transcribe. Used under the FunASR Model License 1.1: credit the source and authors and keep the model name.',
    zh: '口播转写用的识别模型出自阿里 FunAudioLLM 的 SenseVoice-Small，不随程序带，第一次转写时在用户的电脑上下载；按 FunASR 模型开源协议 1.1 使用，写明出处和作者、保留模型名。',
    links: [
      'https://github.com/modelscope/FunASR/blob/main/MODEL_LICENSE',
      'https://github.com/FunAudioLLM/SenseVoice',
    ],
  },
  {
    name: 'Remotion',
    en: 'Release builds do not include Remotion. The source in this repository can build a personal edition with Remotion; whoever builds it uses Remotion under its own license, not MIT.',
    zh: '发布版不带 Remotion。仓库里的源码能打出带 Remotion 的自用版，自己打包的人按 Remotion 自己的许可使用，不在 MIT 之内。',
    links: ['https://www.remotion.dev/license'],
  },
]

function cell(text: string) {
  return text.replace(/\|/g, '\\|')
}

export function noticesText(packages: ThirdPartyPackage[], version: string) {
  const lines = [
    '# Third-party notices / 第三方声明',
    '',
    `Generated by \`pnpm notices\` from the dependencies of the release build (version ${version}); do not edit by hand.`,
    `由 \`pnpm notices\` 从发布版的依赖生成（版本 ${version}），不要手改。`,
    '',
    'The MIT License in `LICENSE` covers this project only. Each third-party component keeps its own license.',
    '`LICENSE` 里的 MIT 只管本项目，第三方组件各按自己的许可。',
    '',
    '## With their own conditions / 有自己条件的',
    '',
  ]
  for (const entry of NOTICED) {
    lines.push(`### ${entry.name}`, '', entry.en, '', entry.zh, '', ...entry.links.map((url) => `- ${url}`), '')
  }
  lines.push(
    `## Packages / 随程序带的包（${packages.length}）`,
    '',
    '| Package | Version | License | Link |',
    '|---|---|---|---|',
    ...packages.map(
      (entry) =>
        `| ${cell(entry.name)} | ${cell(entry.version)} | ${cell(entry.license ?? 'unknown')} | ${entry.url} |`,
    ),
    '',
    'Electron also bundles Chromium and other components; their licenses are in `LICENSES.chromium.html` in the installed app.',
    'Electron 自带的 Chromium 等组件的许可见安装目录里的 `LICENSES.chromium.html`。',
    '',
  )
  return lines.join('\n')
}

export function releaseNotices(repoDir: string) {
  const packages = workspacePackages(workspaceProjects(repoDir), true)
  const electron = electronVersion(repoDir)
  if (electron) {
    packages.push({ name: 'electron', version: electron, license: 'MIT', url: 'https://github.com/electron/electron' })
    packages.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
  }
  return noticesText(packages, productVersion(repoDir))
}

export function productVersion(repoDir: string) {
  return readManifest(join(repoDir, 'desktop'))?.version ?? '0.0.0'
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({
    options: {
      installed: { type: 'string' },
      out: { type: 'string' },
      release: { type: 'boolean', default: false },
      version: { type: 'string' },
      electron: { type: 'string' },
      notices: { type: 'string' },
    },
  })
  if (values.notices) {
    const text = releaseNotices(fileURLToPath(new URL('../../', import.meta.url)))
    if (values.notices === '-') process.stdout.write(text)
    else writeFileSync(values.notices, text)
    process.exit(0)
  }
  if (!values.installed || !values.out || !values.version) {
    throw new Error('用法：node scripts/third-party.ts --installed <node_modules> --out <文件> --version <版本>')
  }
  const packages = installedPackages(values.installed)
  if (values.electron) {
    packages.push({
      name: 'electron',
      version: values.electron,
      license: 'MIT',
      url: 'https://github.com/electron/electron',
    })
    packages.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
  }
  const file = thirdPartyFile({ version: values.version, release: values.release, source: 'installed', packages })
  writeFileSync(values.out, `${JSON.stringify(file, null, 2)}\n`)
  console.log(`第三方列表：${packages.length} 个包 → ${values.out}`)
}
