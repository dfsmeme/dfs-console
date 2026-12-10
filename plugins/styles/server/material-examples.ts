import { randomBytes } from 'node:crypto'
import type { ExampleKind, ExampleSource, FileKind } from '../shared/api.ts'
import { exampleKindOf } from './files.ts'
import type { ExampleRecord, MaterialRecord } from './history.ts'

export interface NewExample {
  id?: string
  kind: ExampleKind
  source: ExampleSource
  name: string
  blob: string
  size: number
  caption?: string
  section?: string | null
  counter?: boolean | number
}

export function newExampleId() {
  return `ex_${randomBytes(4).toString('hex')}`
}

export function materialExamples(files: readonly { path: string; hash: string; size: number; kind: FileKind }[]) {
  return files.flatMap((file): NewExample[] => {
    const kind = exampleKindOf(file.kind)
    return kind ? [{ kind, source: 'materials', name: file.path, blob: file.hash, size: file.size }] : []
  })
}

export function followMaterials(examples: readonly ExampleRecord[], files: readonly MaterialRecord[]) {
  const byPath = new Map(files.map((file) => [file.path, file]))
  const kept: ExampleRecord[] = []
  const known = new Set<string>()
  for (const example of examples) {
    if (example.source !== 'materials') {
      kept.push(example)
      continue
    }
    const file = byPath.get(example.name)
    const kind = file ? exampleKindOf(file.kind) : null
    if (!file || !kind) continue
    known.add(file.path)
    kept.push({ ...example, kind, blob: file.blob, size: file.size })
  }
  let position = Math.max(-1, ...kept.map((example) => example.position))
  for (const file of files) {
    const kind = exampleKindOf(file.kind)
    if (!kind || known.has(file.path)) continue
    position += 1
    kept.push({
      id: newExampleId(),
      position,
      kind,
      source: 'materials',
      name: file.path,
      blob: file.blob,
      size: file.size,
      caption: '',
      section: null,
      counter: 0,
    })
  }
  return kept
}
