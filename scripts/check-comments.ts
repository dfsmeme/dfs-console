import { globSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseSync } from 'oxc-parser'

interface Range {
  start: number
  end: number
}

const args = process.argv.slice(2)
const fix = args.includes('--fix')
const dirs = args.filter((arg) => !arg.startsWith('--'))
if (dirs.length !== 1) {
  console.error('用法：node scripts/check-comments.ts <目录> [--fix]')
  process.exit(2)
}
const root = resolve(dirs[0])
const patterns = ['**/*.{ts,tsx,css,json,html}']
const skippedDirs = ['node_modules', 'dist', 'dist-release', 'dist-personal', 'dist-server', 'coverage', '.cache', 'build', 'out']
const excluded = [/(^|\/)components\/ui\//, /\.gen\.ts$/]

function listFiles() {
  return globSync(patterns, {
    cwd: root,
    exclude: (name) => skippedDirs.includes(String(name)),
  })
    .map((file) => file.split('\\').join('/'))
    .filter((file) => !excluded.some((re) => re.test(file)))
    .sort()
}

function scanComments(text: string, lineComments: boolean): Range[] {
  const ranges: Range[] = []
  let quote = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch !== '/') continue
    const next = text[i + 1]
    if (next === '*') {
      const close = text.indexOf('*/', i + 2)
      const end = close === -1 ? text.length : close + 2
      ranges.push({ start: i, end })
      i = end - 1
    } else if (next === '/' && lineComments) {
      const newline = text.indexOf('\n', i)
      const end = newline === -1 ? text.length : newline
      ranges.push({ start: i, end })
      i = end - 1
    }
  }
  return ranges
}

function collectEmptyJsx(node: unknown, out: Range[]) {
  if (Array.isArray(node)) {
    for (const item of node) collectEmptyJsx(item, out)
    return
  }
  if (!node || typeof node !== 'object') return
  const record = node as Record<string, unknown>
  const expression = record.expression as { type?: string } | undefined
  if (record.type === 'JSXExpressionContainer' && expression?.type === 'JSXEmptyExpression') {
    out.push({ start: record.start as number, end: record.end as number })
  }
  for (const value of Object.values(record)) collectEmptyJsx(value, out)
}

function scriptComments(file: string, text: string, offset = 0): Range[] {
  const result = parseSync(file, text)
  const emptyJsx: Range[] = []
  collectEmptyJsx(result.program, emptyJsx)
  return result.comments.map(({ start, end }) => {
    const container = emptyJsx.find((c) => c.start <= start && end <= c.end)
    const range = container ?? { start, end }
    return { start: range.start + offset, end: range.end + offset }
  })
}

function htmlComments(text: string): Range[] {
  const ranges: Range[] = []
  for (const match of text.matchAll(/<!--[\s\S]*?-->/g)) {
    ranges.push({ start: match.index, end: match.index + match[0].length })
  }
  for (const match of text.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
    const bodyStart = match.index + match[0].indexOf('>') + 1
    ranges.push(...scriptComments('inline.js', match[1], bodyStart))
  }
  return ranges
}

function findComments(file: string, text: string): Range[] {
  if (file.endsWith('.css')) return scanComments(text, false)
  if (file.endsWith('.json')) return scanComments(text, true)
  if (file.endsWith('.html')) return htmlComments(text)
  return scriptComments(file, text)
}

function position(text: string, offset: number) {
  const before = text.slice(0, offset)
  return `${before.split('\n').length}:${offset - before.lastIndexOf('\n')}`
}

function preview(text: string, { start, end }: Range) {
  const firstLine = text.slice(start, end).split('\n')[0].trim()
  return firstLine.length > 60 ? `${firstLine.slice(0, 60)}…` : firstLine
}

function removalRange(text: string, range: Range): Range {
  const lineStart = text.lastIndexOf('\n', range.start - 1) + 1
  const newline = text.indexOf('\n', range.end)
  const lineEnd = newline === -1 ? text.length : newline
  const ownsLines = !text.slice(lineStart, range.start).trim() && !text.slice(range.end, lineEnd).trim()
  if (ownsLines) return { start: lineStart, end: newline === -1 ? lineEnd : lineEnd + 1 }
  let start = range.start
  while (start > lineStart && (text[start - 1] === ' ' || text[start - 1] === '\t')) start--
  return { start, end: range.end }
}

function stripComments(text: string, comments: Range[]) {
  const unique = [...new Map(comments.map((c) => [c.start, c])).values()]
  let result = text
  for (const comment of unique.sort((a, b) => b.start - a.start)) {
    const { start, end } = removalRange(result, comment)
    result = result.slice(0, start) + result.slice(end)
  }
  return result
}

let total = 0
for (const file of listFiles()) {
  const path = join(root, file)
  const text = readFileSync(path, 'utf8')
  const comments = findComments(file, text)
  if (!comments.length) continue
  total += comments.length
  if (fix) {
    writeFileSync(path, stripComments(text, comments))
    console.log(`${file}  删除 ${comments.length} 条注释`)
  } else {
    for (const comment of comments) {
      console.log(`${file}:${position(text, comment.start)}  ${preview(text, comment)}`)
    }
  }
}

if (fix) {
  console.log(`共删除 ${total} 条注释，再运行 pnpm exec biome check --write . 整理格式`)
} else if (total) {
  console.error(`\n发现 ${total} 条注释。代码不写注释，需要说明的约束写进 AGENTS.md 或 docs/`)
  process.exit(1)
}
