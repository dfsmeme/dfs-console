import { createHash } from 'node:crypto'
import { existsSync, globSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseSync } from 'oxc-parser'

// 给助手的文字两份对得上：说明和 skill 的 Markdown 成对（X.md 和 X.en.md），段、清单、工具名、参数名、skill 名一样，
// 英文里没有中文；表（agent-text/ 下的 bilingual）的键由 check-copy 查。中文改了英文没跟着改只提示，记在 agent-text.sums.json。

const HAN = /[\u3400-\u9fff\uf900-\ufaff\u3000-\u303f\uff01-\uff60]/
const EN_SUFFIX = '.en.md'
const SUMS_FILE = 'agent-text.sums.json'

const args = process.argv.slice(2)
const update = args.includes('--update')
const dirs = args.filter((arg) => !arg.startsWith('--'))
if (dirs.length !== 1) {
  console.error('用法：node scripts/check-agent-text.ts <工程目录> [--update]')
  process.exit(2)
}
const root = resolve(dirs[0])
const skippedDirs = ['node_modules', 'dist', 'dist-release', 'dist-personal', 'dist-server', 'coverage', '.cache', 'build', 'out']

let errors = 0
let hints = 0
function error(message: string) {
  errors++
  console.log(message)
}
function hint(message: string) {
  hints++
  console.log(`提示：${message}`)
}

function list(pattern: string) {
  return globSync(pattern, { cwd: root, exclude: (name) => skippedDirs.includes(String(name)) })
    .map((file) => file.split('\\').join('/'))
    .sort()
}

function sha(text: string) {
  return createHash('sha256').update(text).digest('hex').slice(0, 16)
}

function withoutCode(text: string) {
  return text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '')
}

function frontMatter(text: string) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text)
  if (!match) return null
  const fields = new Map<string, string>()
  let section = ''
  for (const line of match[1].split(/\r?\n/)) {
    const top = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line)
    if (top) {
      section = top[1]
      fields.set(section, top[2])
      continue
    }
    const nested = /^\s+([A-Za-z0-9_-]+):\s*(.*)$/.exec(line)
    if (nested) fields.set(`${section}.${nested[1]}`, nested[2])
  }
  return { fields, body: text.slice(match[0].length) }
}

/** 段的骨架：每个标题的级别，和标题下每一级清单有几项。 */
function outline(body: string) {
  const parts: string[] = []
  let items = new Map<number, number>()
  const flush = () => {
    if (items.size) parts.push(`清单 ${[...items].map(([depth, count]) => `${depth}:${count}`).join(',')}`)
    items = new Map()
  }
  let fenced = false
  for (const line of body.split(/\r?\n/)) {
    if (line.startsWith('```')) fenced = !fenced
    if (fenced) continue
    const heading = /^(#{1,6})\s/.exec(line)
    if (heading) {
      flush()
      parts.push(`${heading[1]}`)
      continue
    }
    const item = /^(\s*)(?:-|\d+\.)\s/.exec(line)
    if (item) {
      const depth = item[1].length
      items.set(depth, (items.get(depth) ?? 0) + 1)
    }
  }
  flush()
  return parts
}

/** 不翻译的名字：工具名、参数名（带 _ 的小写词）、skill 名（括号里带 - 的），和不带中文的行内代码。 */
function names(text: string) {
  const found = new Set<string>()
  for (const match of text.matchAll(/`([^`\n]+)`/g)) if (!HAN.test(match[1])) found.add(`\`${match[1]}\``)
  const plain = withoutCode(text)
  for (const match of plain.matchAll(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g)) found.add(match[0])
  for (const match of plain.matchAll(/[（(]([a-z][a-z0-9]*(?:-[a-z0-9]+)+)[）)]/g)) found.add(`(${match[1]})`)
  return found
}

function compareNames(where: string, zh: string, en: string) {
  const zhNames = names(zh)
  const enNames = names(en)
  const missing = [...zhNames].filter((name) => !enNames.has(name))
  // 中文里带汉字的行内代码（示例文件名、标记）译成英文，英文多出的行内代码不算
  const extra = [...enNames].filter((name) => !zhNames.has(name) && !name.startsWith('`'))
  if (missing.length) error(`${where}：英文里少了 ${missing.join('、')}`)
  if (extra.length) error(`${where}：英文里多了 ${extra.join('、')}`)
}

function checkPair(zhFile: string, enFile: string) {
  const zh = readFileSync(join(root, zhFile), 'utf8')
  const en = readFileSync(join(root, enFile), 'utf8')
  const zhFront = frontMatter(zh)
  const enFront = frontMatter(en)
  if (Boolean(zhFront) !== Boolean(enFront)) error(`${enFile}：开头的 --- 段和中文的不一样`)
  if (zhFront && enFront) {
    const zhKeys = [...zhFront.fields.keys()].sort().join(',')
    const enKeys = [...enFront.fields.keys()].sort().join(',')
    if (zhKeys !== enKeys) error(`${enFile}：开头的字段 ${enKeys} 和中文的 ${zhKeys} 不一样`)
    if (zhFront.fields.get('name') !== enFront.fields.get('name')) error(`${enFile}：name 要和中文的一样`)
  }
  const zhOutline = outline(zhFront?.body ?? zh)
  const enOutline = outline(enFront?.body ?? en)
  if (zhOutline.join(' | ') !== enOutline.join(' | '))
    error(`${enFile}：段和清单和中文的对不上\n  zh: ${zhOutline.join(' | ')}\n  en: ${enOutline.join(' | ')}`)
  compareNames(enFile, zh, en)
  withoutCode(en)
    .split('\n')
    .forEach((line, at) => {
      if (HAN.test(line)) error(`${enFile}:${at + 1}  英文里有中文：${line.trim().slice(0, 60)}`)
    })
}

function markdownPairs() {
  const zhFiles = [...list('agent/**/*.md'), ...list('skills/*/SKILL.md')].filter((file) => !file.endsWith(EN_SUFFIX))
  for (const file of list('**/*.en.md')) {
    const zh = `${file.slice(0, -EN_SUFFIX.length)}.md`
    if (!existsSync(join(root, zh))) error(`${file}：没有对应的中文 ${zh}`)
  }
  const pairs: [string, string][] = []
  for (const zh of zhFiles) {
    const en = `${zh.slice(0, -'.md'.length)}${EN_SUFFIX}`
    if (!existsSync(join(root, en))) {
      error(`${zh}：缺英文版 ${en}`)
      continue
    }
    checkPair(zh, en)
    pairs.push([zh, en])
  }
  return pairs
}

interface Span {
  start: number
  end: number
}

/** agent-text/ 下的表：bilingual({ zh: {…}, en: {…} }) 里两份各自的原文。 */
function tableSides(file: string) {
  const text = readFileSync(join(root, file), 'utf8')
  const sides: Record<'zh' | 'en', string[]> = { zh: [], en: [] }
  const visit = (node: unknown) => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item)
      return
    }
    if (!node || typeof node !== 'object') return
    const record = node as { type?: string; key?: { name?: string }; value?: Span } & Record<string, unknown>
    if (record.type === 'Property' && (record.key?.name === 'zh' || record.key?.name === 'en') && record.value) {
      sides[record.key.name as 'zh' | 'en'].push(text.slice(record.value.start, record.value.end))
    }
    for (const [key, value] of Object.entries(record)) if (key !== 'parent') visit(value)
  }
  visit(parseSync(file, text).program)
  return { zh: sides.zh.join('\n'), en: sides.en.join('\n') }
}

type Sums = Record<string, { zh: string; en: string }>

function readSums(): Sums {
  const file = join(root, SUMS_FILE)
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Sums) : {}
}

const pairs = markdownPairs()
const current: Sums = {}
for (const [zh, en] of pairs) {
  current[zh] = { zh: sha(readFileSync(join(root, zh), 'utf8')), en: sha(readFileSync(join(root, en), 'utf8')) }
}
for (const file of list('**/agent-text/**/*.ts')) {
  const sides = tableSides(file)
  if (!sides.zh || !sides.en) continue
  current[file] = { zh: sha(sides.zh), en: sha(sides.en) }
}

if (update) {
  const sorted = Object.fromEntries(Object.entries(current).sort(([a], [b]) => a.localeCompare(b)))
  if (Object.keys(sorted).length) writeFileSync(join(root, SUMS_FILE), `${JSON.stringify(sorted, null, 2)}\n`)
} else {
  const recorded = readSums()
  for (const [file, now] of Object.entries(current)) {
    const was = recorded[file]
    if (!was) hint(`${file} 还没记指纹：两份对好以后跑 node scripts/check-agent-text.ts <工程目录> --update`)
    else if (was.zh !== now.zh && was.en === now.en) hint(`${file} 的中文改了，英文没跟着改`)
    else if (was.zh !== now.zh || was.en !== now.en) hint(`${file} 改过：两份对好以后跑 --update 记下`)
  }
  for (const file of Object.keys(recorded)) if (!current[file]) hint(`${SUMS_FILE} 里的 ${file} 已经没有了，跑 --update 清掉`)
}

if (errors) {
  console.error(`\n给助手的文字检查发现 ${errors} 处。中英两份的段、清单、工具名、参数名、skill 名要一样（docs/specs/console.md 的"给助手的说明"）`)
  process.exit(1)
}
if (hints) console.error(`\n给助手的文字有 ${hints} 处提示（不拦）`)
