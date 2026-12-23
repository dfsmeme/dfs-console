import path from 'node:path'
import { type EngineProject, HYPERFRAMES_ENTRY, type SourceLocation } from '@dfs/contracts'
import { ELEMENT_REF_LIMIT, type ElementRef } from '../shared/api.ts'
import { readSources } from './film-check.ts'
import { withoutComments } from './frame-page.ts'

export interface SourceNode {
  tag: string
  attrs: Map<string, string>
  start: number
  children: SourceNode[]
}

const TAG = /<(\/?)([A-Za-z][\w:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/g
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title'])
const VOID = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
])
const ID_SELECTOR = /^#(.+)$/
const ATTR_SELECTOR = /^\[(data-composition-id|data-hf-group)="(.*)"\]$/
const CLASS_SELECTOR = /^\.(.+)$/

function attrsOf(text: string) {
  const attrs = new Map<string, string>()
  for (const match of text.matchAll(ATTR)) {
    const name = (match[1] ?? '').toLowerCase()
    if (name && !attrs.has(name)) attrs.set(name, match[2] ?? match[3] ?? match[4] ?? '')
  }
  return attrs
}

export function parseSourceTree(source: string): SourceNode {
  const html = withoutComments(source)
  const root: SourceNode = { tag: '#root', attrs: new Map(), start: 0, children: [] }
  const stack: SourceNode[] = [root]
  TAG.lastIndex = 0
  for (let match = TAG.exec(html); match; match = TAG.exec(html)) {
    const closing = match[1] === '/'
    const tag = (match[2] ?? '').toLowerCase()
    if (closing) {
      const at = stack.findLastIndex((node) => node.tag === tag)
      if (at > 0) stack.length = at
      continue
    }
    const node: SourceNode = { tag, attrs: attrsOf(match[3] ?? ''), start: match.index, children: [] }
    ;(stack.at(-1) as SourceNode).children.push(node)
    if (RAW_TEXT.has(tag)) {
      const end = html.toLowerCase().indexOf(`</${tag}`, TAG.lastIndex)
      TAG.lastIndex = end < 0 ? html.length : end
      continue
    }
    if (!VOID.has(tag) && match[4] !== '/') stack.push(node)
  }
  return root
}

export function walk(node: SourceNode, visit: (node: SourceNode) => void) {
  for (const child of node.children) {
    visit(child)
    walk(child, visit)
  }
}

function matching(root: SourceNode, test: (node: SourceNode) => boolean) {
  const found: SourceNode[] = []
  walk(root, (node) => {
    if (test(node)) found.push(node)
  })
  return found
}

function unescapeCss(value: string) {
  return value.replace(/\\(.)/g, '$1')
}

function bySelector(root: SourceNode, ref: ElementRef): SourceNode | null {
  const selector = ref.selector ?? ''
  const id = ID_SELECTOR.exec(selector)
  if (id) return matching(root, (node) => node.attrs.get('id') === unescapeCss(id[1] ?? ''))[0] ?? null
  const attr = ATTR_SELECTOR.exec(selector)
  if (attr) {
    const [, name = '', value = ''] = attr
    return matching(root, (node) => node.attrs.get(name) === unescapeCss(value))[0] ?? null
  }
  const cls = CLASS_SELECTOR.exec(selector)
  if (cls) {
    const name = unescapeCss(cls[1] ?? '')
    const found = matching(root, (node) => (node.attrs.get('class') ?? '').split(/\s+/).includes(name))
    return found[ref.before] ?? null
  }
  return null
}

function elementChildren(node: SourceNode): SourceNode[] {
  return node.children.flatMap((child) => (child.tag === 'template' ? elementChildren(child) : [child]))
}

function byPath(anchor: SourceNode, steps: readonly number[]): SourceNode | null {
  let node: SourceNode | null = anchor
  for (const step of steps) node = node ? (elementChildren(node)[step] ?? null) : null
  return node
}

export function positionAt(text: string, offset: number) {
  const before = text.slice(0, offset)
  return { line: before.split('\n').length, column: offset - before.lastIndexOf('\n') }
}

export function sourceFileOf(file: string | null) {
  if (!file) return HYPERFRAMES_ENTRY
  const clean = path.posix.normalize(file.split(/[?#]/, 1)[0] ?? '').replace(/^(\.\/)+/, '')
  return clean.startsWith('..') || path.posix.isAbsolute(clean) ? null : clean
}

export function locateElements(
  sources: readonly { file: string; text: string }[],
  refs: readonly ElementRef[],
  prefix: string,
): (SourceLocation | null)[] {
  const trees = new Map<string, SourceNode>()
  const treeOf = (file: string) => {
    let tree = trees.get(file)
    if (!tree) {
      const text = sources.find((source) => source.file === file)?.text
      if (text === undefined) return null
      tree = parseSourceTree(text)
      trees.set(file, tree)
    }
    return tree
  }
  const nodes: (SourceNode | null)[] = []
  const files: (string | null)[] = []
  refs.forEach((ref) => {
    const file = sourceFileOf(ref.file)
    const tree = file ? treeOf(file) : null
    const node = tree && ref.selector ? bySelector(tree, ref) : null
    nodes.push(node)
    files.push(node ? file : null)
  })
  refs.forEach((ref, index) => {
    if (nodes[index] || ref.anchor === null) return
    const anchor = nodes[ref.anchor]
    const node = anchor ? byPath(anchor, ref.path) : null
    if (node && node.tag === ref.tag.toLowerCase()) {
      nodes[index] = node
      files[index] = files[ref.anchor] ?? null
    }
  })
  return nodes.map((node, index) => {
    const file = files[index]
    const text = file ? sources.find((source) => source.file === file)?.text : undefined
    if (!node || !file || text === undefined) return null
    return { file: path.posix.join(prefix, file), ...positionAt(text, node.start) }
  })
}

export async function locateHyperframesElements(
  repoDir: string,
  { engine, dir }: EngineProject,
  refs: readonly ElementRef[],
) {
  const { sources } = await readSources(path.join(repoDir, dir), undefined, engine)
  return locateElements(sources, refs, dir)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function shortText(value: unknown) {
  return typeof value === 'string' && value.length <= 2000 ? value : null
}

export function parseElementsRequest(body: unknown): ElementRef[] | null {
  if (!isRecord(body) || !Array.isArray(body.elements) || body.elements.length > ELEMENT_REF_LIMIT) return null
  const refs: ElementRef[] = []
  for (const [index, entry] of body.elements.entries()) {
    if (!isRecord(entry)) return null
    const tag = shortText(entry.tag)
    const before = entry.before
    const anchor = entry.anchor
    const steps = entry.path
    if (!tag || typeof before !== 'number' || !Number.isInteger(before) || before < 0) return null
    if (anchor !== null && (typeof anchor !== 'number' || !Number.isInteger(anchor) || anchor <= index)) return null
    if (anchor !== null && anchor >= body.elements.length) return null
    if (!Array.isArray(steps) || steps.length > ELEMENT_REF_LIMIT) return null
    if (!steps.every((step) => typeof step === 'number' && Number.isInteger(step) && step >= 0)) return null
    refs.push({
      file: entry.file === null ? null : shortText(entry.file),
      tag,
      selector: entry.selector === null ? null : shortText(entry.selector),
      before,
      anchor,
      path: steps as number[],
    })
  }
  return refs
}
