import { bothOf, type LocalizedText, localized } from '@dfs/contracts'
import type { FileKind, MaterialFile } from '../../../shared/api'
import { materialTreeCopy } from '../copy/library/material-tree'

export interface TreeDir {
  kind: 'dir'
  name: string
  path: string
  children: TreeNode[]
  count: number
}

export interface TreeFile {
  kind: 'file'
  name: string
  path: string
  file: MaterialFile
}

export type TreeNode = TreeDir | TreeFile

const collator = new Intl.Collator('zh-Hans-CN', { numeric: true })

function sortNodes(nodes: TreeNode[]) {
  nodes.sort((a, b) => (a.kind === b.kind ? collator.compare(a.name, b.name) : a.kind === 'dir' ? -1 : 1))
  for (const node of nodes) if (node.kind === 'dir') sortNodes(node.children)
  return nodes
}

export function buildTree(files: readonly MaterialFile[]): TreeNode[] {
  const root: TreeDir = { kind: 'dir', name: '', path: '', children: [], count: 0 }
  for (const file of files) {
    const parts = file.path.split('/')
    let dir = root
    dir.count++
    for (const [at, part] of parts.slice(0, -1).entries()) {
      const path = parts.slice(0, at + 1).join('/')
      let next = dir.children.find((node): node is TreeDir => node.kind === 'dir' && node.name === part)
      if (!next) {
        next = { kind: 'dir', name: part, path, children: [], count: 0 }
        dir.children.push(next)
      }
      next.count++
      dir = next
    }
    dir.children.push({ kind: 'file', name: parts.at(-1) ?? file.path, path: file.path, file })
  }
  return sortNodes(root.children)
}

export function foldersOf(path: string) {
  const parts = path.split('/').slice(0, -1)
  return parts.map((_, at) => parts.slice(0, at + 1).join('/'))
}

export function resolveMaterialLink(from: string, href: string): string | null {
  if (!href || href.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return null
  const clean = href.split(/[?#]/)[0] ?? ''
  let decoded: string
  try {
    decoded = decodeURIComponent(clean)
  } catch {
    return null
  }
  const parts = decoded.startsWith('/') ? [] : (foldersOf(from).at(-1)?.split('/') ?? [])
  for (const part of decoded.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      if (!parts.length) return null
      parts.pop()
    } else parts.push(part)
  }
  return parts.length ? parts.join('/') : null
}

const KIND_NAMES: Record<FileKind, LocalizedText> = {
  markdown: 'Markdown',
  text: bothOf(materialTreeCopy, 'text'),
  image: bothOf(materialTreeCopy, 'image'),
  video: bothOf(materialTreeCopy, 'video'),
  audio: bothOf(materialTreeCopy, 'audio'),
  font: bothOf(materialTreeCopy, 'font'),
  other: bothOf(materialTreeCopy, 'file'),
}

export function kindName(file: Pick<MaterialFile, 'kind' | 'path'>) {
  const base = file.path.slice(file.path.lastIndexOf('/') + 1)
  const dot = base.lastIndexOf('.')
  const extension = dot > 0 ? base.slice(dot + 1).toUpperCase() : ''
  const name = localized(KIND_NAMES[file.kind])
  return extension && file.kind !== 'markdown' ? `${name} · ${extension}` : name
}
