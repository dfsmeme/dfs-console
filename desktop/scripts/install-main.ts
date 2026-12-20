import { execFileSync, spawn } from 'node:child_process'
import { createWriteStream, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { trustedKey } from '@dfs/updater/envelope'
import { DEFAULT_UPDATE_FEED } from '../src/updates.ts'
import { alive, BUILD_DIR, mainVersion, shellQuote } from './install-plan.ts'
import { publishedManifest } from './release-plan.ts'

const USAGE = `用法：pnpm install:main [--mac <SSH 主机>] [选项]

从本地 main 打自用桌面包（带 Remotion，Claude 登录同发布版），装到这台 Linux 和（给了 --mac 时）那台 Mac。都打好了才开始装，有任务在跑就不装。

  --mac <SSH 主机>   一起更新的 Mac，要能免密 SSH，装好 git、Node.js 24 以上和 pnpm
  --ref <提交>       默认 main
  --wait             有任务在跑时等它们做完再装
  --open             装好后打开应用（默认只把原来开着的重新打开）
  --build-only       只打包，不装`

const { values } = parseArgs({
  options: {
    mac: { type: 'string' },
    ref: { type: 'string', default: 'main' },
    wait: { type: 'boolean', default: false },
    open: { type: 'boolean', default: false },
    'build-only': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
})
if (values.help) {
  console.log(USAGE)
  process.exit(0)
}
if (process.platform !== 'linux') throw new Error('在 Linux 上运行，Mac 用 --mac 指定')
if (values.mac?.startsWith('-')) throw new Error(`SSH 主机名不对：${values.mac}`)

const repoDir = new URL('../../', import.meta.url).pathname
const buildDir = join(homedir(), BUILD_DIR)
const lockFile = join(buildDir, 'install-main.pid')
const git = (...args: string[]) => execFileSync('git', args, { cwd: repoDir, encoding: 'utf8' }).trim()

interface Machine {
  name: string
  log: string
  command: (script: string) => [string, string[]]
}

const machines: Machine[] = [
  { name: '这台 Linux', log: join(buildDir, 'linux.log'), command: (script) => ['bash', ['-c', script]] },
]
const { mac } = values
if (mac)
  machines.push({
    name: mac,
    log: join(buildDir, 'mac.log'),
    command: (script) => [
      'ssh',
      [
        ...['BatchMode=yes', 'ConnectTimeout=40', 'ServerAliveInterval=15'].flatMap((option) => ['-o', option]),
        mac,
        `bash -c ${shellQuote(script)}`,
      ],
    ],
  })

const PRELUDE = `set -euo pipefail
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin" CI=1
root="$HOME/${BUILD_DIR}"
mkdir -p "$root/tmp"
export TMPDIR="$root/tmp"
cd "$root"
`

function run(machine: Machine, script: string, output: 'log' | 'screen') {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(...machine.command(PRELUDE + script), { stdio: ['ignore', 'pipe', 'pipe'] })
    const log = createWriteStream(machine.log, { flags: 'a' })
    for (const stream of [child.stdout, child.stderr]) {
      stream.pipe(log, { end: false })
      if (output === 'screen') stream.on('data', (chunk) => process.stdout.write(chunk))
    }
    child.once('error', reject)
    child.once('close', (code) =>
      log.end(() =>
        code === 0 ? resolve() : reject(new Error(`${machine.name} 没做完（退出码 ${code}），看 ${machine.log}`)),
      ),
    )
  })
}

function sendSource(machine: Machine, commit: string) {
  const archive = execFileSync('git', ['archive', commit], { cwd: repoDir, maxBuffer: 1024 ** 3 })
  const [command, args] = machine.command(`${PRELUDE}rm -rf source\nmkdir source\ntar -xf - -C source\n`)
  execFileSync(command, args, { input: archive, stdio: ['pipe', 'inherit', 'inherit'] })
}

function failures(results: PromiseSettledResult<void>[]) {
  const failed = results.filter((result) => result.status === 'rejected')
  if (failed.length) throw new Error(failed.map((result) => (result.reason as Error).message).join('\n'))
}

function takeLock() {
  mkdirSync(buildDir, { recursive: true })
  try {
    const pid = Number(readFileSync(lockFile, 'utf8'))
    if (alive(pid)) throw new Error(`另一次更新正在进行（进程 ${pid}），等它做完`)
    rmSync(lockFile)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  writeFileSync(lockFile, String(process.pid), { flag: 'wx' })
  process.once('exit', () => rmSync(lockFile, { force: true }))
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => process.exit(1))
}

try {
  takeLock()
  const commit = git('rev-parse', '--verify', `${values.ref}^{commit}`)
  const { keys } = JSON.parse(readFileSync(join(repoDir, 'desktop', 'update-keys.json'), 'utf8')) as {
    keys: { publicKey: string }[]
  }
  const published = await publishedManifest(
    fetch,
    DEFAULT_UPDATE_FEED,
    keys.map((key) => trustedKey(key.publicKey)),
  )
  const version = mainVersion({
    packaged: JSON.parse(git('show', `${commit}:desktop/package.json`)).version,
    published: published?.version ?? null,
    commit,
    at: new Date(),
  })
  console.log(`${git('log', '-1', '--format=%h %s', commit)}\n版本 ${version}，公开版 ${published?.version ?? '没有'}`)

  for (const machine of machines) {
    rmSync(machine.log, { force: true })
    sendSource(machine, commit)
  }
  console.log(`打包：${machines.map((machine) => machine.name).join('、')}`)
  const build = `cd source
pnpm install --frozen-lockfile --prefer-offline
pnpm --filter @dfs/desktop stage --edition personal --main --version '${version}'
pnpm --filter @dfs/desktop package --edition personal
`
  failures(await Promise.allSettled(machines.map((machine) => run(machine, build, 'log'))))
  if (values['build-only']) {
    console.log(`打好了，在各台的 ~/${BUILD_DIR}/source/desktop/out/personal/`)
  } else {
    const flags = [values.wait && '--wait', values.open && '--open'].filter(Boolean).join(' ')
    const install = `node source/desktop/scripts/install-package.ts --version '${version}' ${flags}\nrm -rf source tmp\n`
    for (const machine of machines) {
      console.log(`\n安装：${machine.name}`)
      await run(machine, install, 'screen')
    }
    console.log(`\n${machines.map((machine) => machine.name).join('、')}：都是 ${version}`)
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
