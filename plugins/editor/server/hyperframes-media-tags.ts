import path from 'node:path'
import type { MediaTag, MediaTagName } from '../shared/api.ts'
import { isLocal, readSources, relativeTo } from './hyperframes-check.ts'
import { parseSourceTree, positionAt, type SourceNode, walk } from './hyperframes-elements.ts'

const MEDIA_TAGS: ReadonlySet<string> = new Set<MediaTagName>(['video', 'audio', 'img'])

function decoded(file: string) {
  return file
    .split('/')
    .map((segment) => {
      try {
        return decodeURIComponent(segment)
      } catch {
        return segment
      }
    })
    .join('/')
}

export function mediaSrcOf(file: string, url: string | null) {
  const trimmed = url?.trim() ?? ''
  if (!trimmed || !isLocal(trimmed)) return null
  const resolved = relativeTo(file, trimmed)
  return resolved.startsWith('..') || resolved === '.' ? null : decoded(resolved)
}

function srcAttribute(node: SourceNode) {
  const own = node.attrs.get('src') ?? node.attrs.get('data-src')
  if (own) return own
  return node.children.find((child) => child.tag === 'source' && child.attrs.get('src'))?.attrs.get('src') ?? null
}

export function mediaTagsOf(file: string, text: string, prefix: string): MediaTag[] {
  const tags: MediaTag[] = []
  walk(parseSourceTree(text), (node) => {
    if (!MEDIA_TAGS.has(node.tag)) return
    tags.push({
      file: path.posix.join(prefix, file),
      ...positionAt(text, node.start),
      tag: node.tag as MediaTagName,
      id: node.attrs.get('id') || node.attrs.get('data-hf-id') || null,
      src: mediaSrcOf(file, srcAttribute(node)),
      muted: node.attrs.has('muted') || (node.tag === 'video' && node.attrs.get('data-has-audio') === 'false'),
    })
  })
  return tags
}

export async function hyperframesMediaTags(repoDir: string, dir: string): Promise<MediaTag[]> {
  const { sources } = await readSources(path.join(repoDir, dir))
  return sources.flatMap(({ file, text }) => (/\.html?$/i.test(file) ? mediaTagsOf(file, text, dir) : []))
}
