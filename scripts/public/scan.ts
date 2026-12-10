import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { matchesAny, type PublicRules, readRules, readWords } from './rules.ts'

export type HitKind = 'email' | 'home-path' | 'private-word' | 'media' | 'secret' | 'env-file'

export interface Hit {
  file: string
  line: number | null
  kind: HitKind
  detail: string
}

export interface ScanOptions {
  rules: PublicRules
  privateWords: string[]
  privateEmailHashes: Set<string>
}

const MEDIA =
  /\.(png|jpe?g|gif|webp|avif|bmp|tiff?|ico|icns|heic|svg|mp4|mov|m4v|webm|mkv|avi|wav|mp3|m4a|aac|flac|ogg|opus)$/i

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g

const HOME_PATH = /(?<![\w.~-])\/(?:home|Users)\/([A-Za-z0-9_][A-Za-z0-9._-]*)/g

const ENCODED_HOME = /-(?:home|Users)-([A-Za-z0-9_]+)-/g

const WINDOWS_HOME = /[A-Za-z]:\\{1,2}Users\\{1,2}([A-Za-z0-9_][A-Za-z0-9._-]*)/g

const SECRETS: [string, RegExp][] = [
  ['Anthropic API key', /(?<![A-Za-z0-9])sk-ant-[A-Za-z0-9]+-[A-Za-z0-9_-]{40,}/],
  ['OpenAI API key', /(?<![A-Za-z0-9])sk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{40,}/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/],
  ['AWS access key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['private key', /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/],
  ['JWT', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['Tailscale auth key', /\btskey-[a-z]+-[A-Za-z0-9]{10,}-[A-Za-z0-9]{10,}/],
  ['赋值给密钥的长串', /\b(?:api[_-]?key|secret|token|password|passwd)["']?\s*[:=]\s*["'][A-Za-z0-9+/_=-]{32,}["']/i],
]

export function emailHash(email: string) {
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex')
}

const PUBLIC_EMAIL = /(@users\.noreply\.github\.com|^noreply@github\.com|@example\.(com|org|net)|\.invalid)$/i

export function privateEmailHashes(repoDir: string) {
  const emails = new Set<string>()
  const run = (args: string[]) => {
    try {
      return execFileSync('git', args, { cwd: repoDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    } catch {
      return ''
    }
  }
  for (const line of run(['config', '--get-all', 'user.email']).split('\n')) emails.add(line)
  for (const line of run(['log', '--all', '--format=%ae%n%ce']).split('\n')) emails.add(line)
  const hashes = new Set<string>()
  for (const email of emails) {
    if (email.includes('@') && !PUBLIC_EMAIL.test(email.trim())) hashes.add(emailHash(email))
  }
  return hashes
}

export function listFiles(root: string) {
  const files: string[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      if (name === '.git' || name === 'node_modules') continue
      const path = join(dir, name)
      if (statSync(path).isDirectory()) walk(path)
      else files.push(relative(root, path).split('\\').join('/'))
    }
  }
  walk(root)
  return files
}

function isText(buffer: Buffer) {
  return !buffer.subarray(0, 8000).includes(0)
}

export function scanText(file: string, text: string, options: ScanOptions): Hit[] {
  const hits: Hit[] = []
  const placeholders = new Set(options.rules.placeholders.map((name) => name.toLowerCase()))
  const words = options.privateWords.map((word) => word.toLowerCase())
  const lines = text.split('\n')
  lines.forEach((content, index) => {
    const line = index + 1
    for (const match of content.matchAll(EMAIL)) {
      if (options.privateEmailHashes.has(emailHash(match[0]))) {
        hits.push({ file, line, kind: 'email', detail: `第 ${(match.index ?? 0) + 1} 列是负责人用过的邮箱` })
      }
    }
    for (const pattern of [HOME_PATH, ENCODED_HOME, WINDOWS_HOME]) {
      for (const match of content.matchAll(pattern)) {
        if (!placeholders.has(match[1].toLowerCase())) {
          hits.push({ file, line, kind: 'home-path', detail: `第 ${(match.index ?? 0) + 1} 列是本机的用户目录` })
        }
      }
    }
    const lower = content.toLowerCase()
    words.forEach((word, wordIndex) => {
      const at = lower.indexOf(word)
      if (at >= 0) {
        hits.push({ file, line, kind: 'private-word', detail: `第 ${at + 1} 列是清单里的第 ${wordIndex + 1} 个词` })
      }
    })
    for (const [name, pattern] of SECRETS) {
      const match = pattern.exec(content)
      if (match) {
        hits.push({ file, line, kind: 'secret', detail: `第 ${match.index + 1} 列像${name}` })
        break
      }
    }
  })
  return hits
}

export function scanPath(file: string, options: ScanOptions): Hit[] {
  const hits: Hit[] = []
  const name = basename(file)
  if (/^\.env(\..+)?$/.test(name) && name !== '.env.example') {
    hits.push({ file, line: null, kind: 'env-file', detail: '环境变量文件' })
  }
  if (MEDIA.test(file) && !matchesAny(file, options.rules.media)) {
    hits.push({ file, line: null, kind: 'media', detail: '图片、视频或音频，不在 rules.txt 的 [media] 里' })
  }
  for (const hit of scanText(file, file, options)) {
    if (hit.kind !== 'secret') hits.push({ ...hit, line: null, detail: `文件名：${hit.detail}` })
  }
  return hits
}

export function scanTree(root: string, options: ScanOptions) {
  const files = listFiles(root)
  const hits: Hit[] = []
  for (const file of files) {
    hits.push(...scanPath(file, options))
    const buffer = readFileSync(join(root, file))
    if (isText(buffer)) hits.push(...scanText(file, buffer.toString('utf8'), options))
  }
  return { files, hits }
}

export function formatHit(hit: Hit) {
  const where = hit.line === null ? hit.file : `${hit.file}:${hit.line}`
  return `${where}  [${hit.kind}] ${hit.detail}`
}

export function scanOptions(repoDir: string): ScanOptions {
  const wordsFile = join(repoDir, 'scripts', 'public', 'private-words.txt')
  return {
    rules: readRules(join(repoDir, 'scripts', 'public', 'rules.txt')),
    privateWords: existsSync(wordsFile) ? readWords(wordsFile) : [],
    privateEmailHashes: privateEmailHashes(repoDir),
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { positionals } = parseArgs({ allowPositionals: true })
  if (positionals.length !== 1) {
    console.error('用法：node scripts/public/scan.ts <要扫的目录>')
    process.exit(2)
  }
  const repoDir = resolve(import.meta.dirname, '..', '..')
  const { files, hits } = scanTree(resolve(positionals[0]), scanOptions(repoDir))
  for (const hit of hits) console.log(formatHit(hit))
  console.log(hits.length ? `扫到 ${hits.length} 处，停下` : `扫了 ${files.length} 个文件，没有扫到`)
  process.exit(hits.length ? 1 : 0)
}
