import { existsSync, globSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseSync } from 'oxc-parser'

const HAN = /[\u3400-\u9fff\uf900-\ufaff\u3000-\u303f\uff01-\uff60]/
const LANGUAGES = ['zh', 'en'] as const

const args = process.argv.slice(2)
if (args.length !== 1) {
  console.error('用法：node scripts/check-copy.ts <工程目录>')
  process.exit(2)
}
const root = resolve(args[0])
const skippedDirs = ['node_modules', 'dist', 'dist-release', 'dist-personal', 'dist-server', 'coverage', '.cache', 'build', 'out', 'skills', 'agent', 'test-fixtures', 'resources', 'scripts']
const COPY_FILE = /(^|\/)copy(\/.*)?\.ts$|(^|\/)copy\/.+\.ts$/
// 给助手的文字（agent-text/ 下）也是中英两份的表，和界面文案一样查键
const AGENT_TEXT_FILE = /(^|\/)agent-text\/.+\.ts$/
const TEST_FILE = /(\.test\.tsx?$|(^|\/)testing\.ts$|(^|\/)test-[^/]*\.tsx?$|\.d\.ts$|(^|\/)components\/ui\/)/

let total = 0
function problems(message: string) {
  total++
  console.log(message)
}

interface Config {
  agentText: string[]
}

function readConfig(): Config {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { copyCheck?: Partial<Config> }
  return { agentText: pkg.copyCheck?.agentText ?? [] }
}

const config = readConfig()
const agentFiles = new Set(
  config.agentText.flatMap((pattern) => globSync(pattern, { cwd: root }).map((file) => file.split('\\').join('/'))),
)
for (const pattern of config.agentText) {
  if (!globSync(pattern, { cwd: root }).length) problems(`package.json copyCheck.agentText：${pattern} 没有对上任何文件`)
}

function listSources() {
  return globSync('**/*.{ts,tsx}', { cwd: root, exclude: (name) => skippedDirs.includes(String(name)) })
    .map((file) => file.split('\\').join('/'))
    .sort()
}

function kindOf(value: unknown): string {
  if (typeof value === 'function') return `function/${value.length}`
  if (Array.isArray(value)) return 'array'
  if (value && typeof value === 'object') return 'object'
  return typeof value
}

function isBilingual(value: unknown): value is Record<(typeof LANGUAGES)[number], unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const keys = Object.keys(value).sort()
  return keys.length === 2 && keys[0] === 'en' && keys[1] === 'zh'
}

function sampleArgs(fn: (...args: unknown[]) => unknown) {
  return Array.from({ length: fn.length }, () => 1)
}

function checkText(where: string, language: string, text: string) {
  if (!text.trim()) problems(`${where}（${language}）是空的`)
  if (language === 'en' && HAN.test(text)) problems(`${where}（en）里有中文：${text.slice(0, 60)}`)
}

function compare(where: string, zh: unknown, en: unknown) {
  const zhKind = kindOf(zh)
  const enKind = kindOf(en)
  if (zhKind !== enKind) {
    problems(`${where}：两份不一样，zh 是 ${zhKind}，en 是 ${enKind}`)
    return
  }
  if (typeof zh === 'string') {
    // 两份都空是有意留的空行
    if (!zh && !en) return
    checkText(where, 'zh', zh)
    checkText(where, 'en', en as string)
    return
  }
  if (typeof zh === 'function') {
    for (const [language, fn] of [
      ['zh', zh],
      ['en', en],
    ] as const) {
      try {
        const out = (fn as (...args: unknown[]) => unknown)(...sampleArgs(fn as (...args: unknown[]) => unknown))
        if (typeof out === 'string') checkText(where, language, out)
      } catch {}
    }
    return
  }
  if (Array.isArray(zh)) {
    const other = en as unknown[]
    if (zh.length !== other.length) problems(`${where}：两份的条数不一样（zh ${zh.length}，en ${other.length}）`)
    zh.forEach((item, at) => {
      if (at < other.length) compare(`${where}[${at}]`, item, other[at])
    })
    return
  }
  if (zh && typeof zh === 'object') {
    const a = zh as Record<string, unknown>
    const b = en as Record<string, unknown>
    for (const key of Object.keys(a)) {
      if (!(key in b)) problems(`${where}.${key}：en 缺这个键`)
      else compare(`${where}.${key}`, a[key], b[key])
    }
    for (const key of Object.keys(b)) if (!(key in a)) problems(`${where}.${key}：en 多出这个键`)
  }
}

async function checkTables(files: string[]) {
  for (const file of files) {
    const module = (await import(pathToFileURL(join(root, file)).href)) as Record<string, unknown>
    let tables = 0
    for (const [name, value] of Object.entries(module)) {
      if (!isBilingual(value)) continue
      tables++
      compare(`${file} ${name}`, value.zh, value.en)
    }
    if (!tables) problems(`${file}：文案文件里没有导出中英两份的表`)
  }
}

const MANIFEST_TEXT: string[][] = [
  ['name'],
  ['description'],
  ['mainWindow', 'name'],
  ['workspace', 'library'],
  ['workspace', 'page'],
  ['windows', '*', 'name'],
  ['climb', 'name'],
  ['climb', 'dimensions', '*', 'name'],
  ['climb', 'scopeHint'],
  ['stages', '*', 'name'],
  ['stages', '*', 'summary'],
  ['stages', '*', 'example'],
  ['stages', '*', 'guide'],
  ['agentGuide', '*', 'title'],
  ['agentGuide', '*', 'summary'],
  ['settings', '*', 'label'],
  ['settings', '*', 'description'],
  ['settings', '*', 'group'],
  ['settings', '*', 'input', 'options', '*', 'label'],
  ['settings', '*', 'input', 'placeholder'],
  ['settings', '*', 'input', 'unit'],
]

function walk(value: unknown, path: string[], at: string[], visit: (value: unknown, at: string[]) => void) {
  if (value === undefined) return
  if (!path.length) {
    visit(value, at)
    return
  }
  const [head, ...rest] = path
  if (head === '*') {
    if (Array.isArray(value)) value.forEach((item, index) => walk(item, rest, [...at, String(index)], visit))
    return
  }
  if (value && typeof value === 'object') walk((value as Record<string, unknown>)[head], rest, [...at, head], visit)
}

function checkManifest() {
  const file = join(root, 'manifest.json')
  if (!existsSync(file)) return
  const manifest = JSON.parse(readFileSync(file, 'utf8')) as unknown
  for (const path of MANIFEST_TEXT) {
    walk(manifest, path, [], (value, at) => {
      const where = `manifest.json ${at.join('.')}`
      if (typeof value === 'string' && !HAN.test(value)) return
      if (!isBilingual(value)) {
        problems(`${where}：有中文时要写成 {"zh": "…", "en": "…"}`)
        return
      }
      for (const language of LANGUAGES) {
        const text = value[language]
        if (typeof text !== 'string') problems(`${where}.${language} 不是文字`)
        else checkText(where, language, text)
      }
    })
  }
}

interface Node {
  type?: string
  start: number
  end: number
  [key: string]: unknown
}

function collectHan(node: unknown, out: Node[]) {
  if (Array.isArray(node)) {
    for (const item of node) collectHan(item, out)
    return
  }
  if (!node || typeof node !== 'object') return
  const record = node as Node
  if (record.type === 'Literal' && typeof record.value === 'string' && HAN.test(record.raw as string)) out.push(record)
  else if (record.type === 'TemplateElement' && HAN.test((record.value as { raw: string }).raw)) out.push(record)
  else if (record.type === 'JSXText' && HAN.test(record.value as string)) out.push(record)
  else if (record.type === 'Literal' && record.regex && HAN.test(record.raw as string)) out.push(record)
  for (const [key, value] of Object.entries(record)) if (key !== 'parent') collectHan(value, out)
}

function position(text: string, offset: number) {
  const before = text.slice(0, offset)
  return before.split('\n').length
}

function checkSources(files: string[]) {
  for (const file of files) {
    if (COPY_FILE.test(file) || AGENT_TEXT_FILE.test(file) || TEST_FILE.test(file) || agentFiles.has(file)) continue
    const text = readFileSync(join(root, file), 'utf8')
    if (!HAN.test(text)) continue
    const found: Node[] = []
    collectHan(parseSync(file, text).program, found)
    for (const node of found) {
      const snippet = text.slice(node.start, node.end).split('\n')[0].trim()
      problems(`${file}:${position(text, node.start)}  界面文字写死在代码里：${snippet.slice(0, 50)}`)
    }
  }
}

function checkPages() {
  const pages = globSync('**/*.{html,js,css}', { cwd: root, exclude: (name) => skippedDirs.includes(String(name)) })
  for (const file of pages.map((page) => page.split('\\').join('/')).sort()) {
    if (agentFiles.has(file)) continue
    readFileSync(join(root, file), 'utf8')
      .split('\n')
      .forEach((line, at) => {
        if (HAN.test(line)) problems(`${file}:${at + 1}  界面文字写死在页面里：${line.trim().slice(0, 50)}`)
      })
  }
}

const sources = listSources()
await checkTables(sources.filter((file) => (COPY_FILE.test(file) || AGENT_TEXT_FILE.test(file)) && !TEST_FILE.test(file)))
checkManifest()
checkSources(sources)
checkPages()

if (total) {
  console.error(
    `\n文案检查发现 ${total} 处。界面上的字两份一起写进文案表（docs/specs/ui.md 的"两种语言"），给助手的说明列进 package.json 的 copyCheck.agentText，不是界面文字的汉字写成 \\u 转义`,
  )
  process.exit(1)
}
