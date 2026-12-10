import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { matchesAny } from './rules.ts'
import { formatHit, listFiles, scanOptions, scanTree } from './scan.ts'

export const AUTHOR_NAME = 'tim'

export const NOTICES_FILE = 'THIRD_PARTY_NOTICES.md'

function git(cwd: string, args: string[], env: NodeJS.ProcessEnv = process.env) {
  return execFileSync('git', args, { cwd, env, encoding: 'utf8', maxBuffer: 1 << 28 }).trim()
}

export function noreplyEmail(json: string) {
  const user = JSON.parse(json) as { id?: unknown; login?: unknown }
  if (typeof user.id !== 'number' || typeof user.login !== 'string' || !user.login) {
    throw new Error('gh api user 没有给出 id 和 login')
  }
  return `${user.id}+${user.login}@users.noreply.github.com`
}

function githubNoreply() {
  const json = execFileSync('gh', ['api', 'user', '--jq', '{id: .id, login: .login}'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  return noreplyEmail(json)
}

export function stageTree(repoDir: string, ref: string, exclude: string[]) {
  const stage = mkdtempSync(join(tmpdir(), 'dfs-public-'))
  const tar = join(stage, '.tree.tar')
  git(repoDir, ['archive', '--format=tar', '-o', tar, ref])
  execFileSync('tar', ['-xf', tar, '-C', stage])
  rmSync(tar)
  const removed: string[] = []
  for (const file of listFiles(stage)) {
    if (matchesAny(file, exclude)) {
      rmSync(join(stage, file))
      removed.push(file)
    }
  }
  const prune = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) {
        prune(path)
        if (!readdirSync(path).length) rmSync(path, { recursive: true })
      }
    }
  }
  prune(stage)
  return { stage, removed }
}

function treeSize(root: string, files: string[]) {
  return files.reduce((sum, file) => sum + statSync(join(root, file)).size, 0)
}

function checkNotices(repoDir: string, stage: string) {
  const committed = join(stage, NOTICES_FILE)
  if (!existsSync(committed)) return `main 上没有 ${NOTICES_FILE}：先跑 pnpm notices 再提交`
  const fresh = execFileSync('node', [join(repoDir, 'console', 'scripts', 'third-party.ts'), '--notices', '-'], {
    cwd: repoDir,
    encoding: 'utf8',
    maxBuffer: 1 << 26,
  })
  return fresh === readFileSync(committed, 'utf8')
    ? null
    : `${NOTICES_FILE} 和现在的依赖对不上：先跑 pnpm notices 再提交`
}

function syncInto(out: string, stage: string) {
  for (const name of readdirSync(out)) {
    if (name !== '.git') rmSync(join(out, name), { recursive: true, force: true })
  }
  cpSync(stage, out, { recursive: true })
}

function prepareOut(out: string) {
  const first = !existsSync(join(out, '.git'))
  if (first) {
    mkdirSync(out, { recursive: true })
    if (readdirSync(out).length) throw new Error(`${out} 不是空目录，也不是 git 仓库`)
    git(out, ['init', '-q', '-b', 'main'])
  } else if (git(out, ['status', '--porcelain'])) {
    throw new Error(`${out} 里有没提交的改动，先处理掉`)
  }
  return first
}

function main() {
  const { values } = parseArgs({
    options: {
      out: { type: 'string' },
      ref: { type: 'string', default: 'main' },
      'dry-run': { type: 'boolean', default: false },
    },
  })
  const dryRun = values['dry-run'] === true
  if (!values.out && !dryRun) {
    console.error('用法：pnpm export:public --out <公开仓库的目录>（只扫不提交：--dry-run）')
    process.exit(2)
  }
  const repoDir = resolve(import.meta.dirname, '..', '..')
  const ref = values.ref ?? 'main'
  const privateCommit = git(repoDir, ['rev-parse', '--short=12', `${ref}^{commit}`])
  const options = scanOptions(repoDir)
  const { stage, removed } = stageTree(repoDir, ref, options.rules.exclude)
  try {
    console.log(`导出 ${ref}（${privateCommit}）：去掉 ${removed.length} 个文件`)
    for (const file of removed) console.log(`  去掉 ${file}`)
    const { files, hits } = scanTree(stage, options)
    for (const hit of hits) console.log(formatHit(hit))
    const noticeProblem = checkNotices(repoDir, stage)
    if (noticeProblem) console.log(noticeProblem)
    if (hits.length || noticeProblem) {
      console.log(hits.length ? `扫到 ${hits.length} 处，停下，公开仓库没有动` : '停下，公开仓库没有动')
      process.exitCode = 1
      return
    }
    const size = treeSize(stage, files)
    console.log(`扫了 ${files.length} 个文件（${(size / 1024 / 1024).toFixed(2)} MB），没有扫到`)
    if (dryRun || !values.out) return
    const out = resolve(values.out)
    const email = githubNoreply()
    const first = prepareOut(out)
    syncInto(out, stage)
    git(out, ['add', '-A'])
    if (!first && !git(out, ['status', '--porcelain'])) {
      console.log('和公开仓库的最新提交一样，不用提交')
      return
    }
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: AUTHOR_NAME,
      GIT_AUTHOR_EMAIL: email,
      GIT_COMMITTER_NAME: AUTHOR_NAME,
      GIT_COMMITTER_EMAIL: email,
    }
    const message = first ? `首次公开（私有仓库 ${privateCommit}）` : `同步私有仓库 ${privateCommit}`
    git(
      out,
      [
        '-c',
        `user.name=${AUTHOR_NAME}`,
        '-c',
        `user.email=${email}`,
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.hooksPath=/dev/null',
        'commit',
        '-q',
        '--no-verify',
        '-m',
        message,
      ],
      env,
    )
    console.log(`公开仓库 ${out} 提交了：${message}（${git(out, ['rev-parse', '--short', 'HEAD'])}）；没有推送`)
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main()
