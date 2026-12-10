import { Readable } from 'node:stream'
import { copyOf, localized } from '@dfs/contracts'
import yazl from 'yazl'
import type { SectionInfo } from '../shared/sections.ts'
import { exporterCopy } from './copy/exporter.ts'
import type { Library } from './library.ts'
import {
  COVER_FILE,
  CURATION_FILE,
  curationMarkdown,
  exampleFileName,
  MANIFEST_FILE,
  MATERIALS_DIR,
  type Manifest,
  type ManifestExample,
  ORIGINALS_DIR,
  PACKAGE_FORMAT,
  PACKAGE_FORMAT_VERSION,
  PROPOSALS_FILE,
  proposalsMarkdown,
  USAGE_FILE,
  usageMarkdown,
} from './package-format.ts'

const COVER_EXTENSIONS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

export type ExportResult =
  | { ok: true; fileName: string; size: number | null; body: ReadableStream<Uint8Array> }
  | { ok: false; error: string }

export function packageFileName(name: string) {
  const safe = name.replace(/[\\/:*?"<>|\p{Cc}]/gu, '_').trim() || 'style'
  return `${safe}.zip`
}

export function contentDisposition(name: string) {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`
}

interface Entry {
  hash: string
  path: string
}

export async function exportStyle(
  library: Library,
  id: string,
  sections: readonly SectionInfo[],
): Promise<ExportResult> {
  const style = library.detail(id)
  if (!style) return { ok: false, error: copyOf(exporterCopy).noStyle(id) }
  const blobs = library.blobs
  const entries: Entry[] = []
  const cover = library.cover(id)
  const coverPath = cover ? `${COVER_FILE}.${COVER_EXTENSIONS[cover.type] ?? 'png'}` : null
  if (cover && coverPath) entries.push({ hash: cover.hash, path: coverPath })
  const materials = new Map<string, string>()
  for (const file of library.materialRecords(id)) {
    materials.set(file.path, file.blob)
    entries.push({ hash: file.blob, path: `${MATERIALS_DIR}${file.path}` })
  }
  const originals: Manifest['originals'] = []
  for (const file of library.originalRecords(id)) {
    const same = materials.get(file.path) === file.blob
    const path = `${same ? MATERIALS_DIR : ORIGINALS_DIR}${file.path}`
    if (!same) entries.push({ hash: file.blob, path })
    originals.push({ path: file.path, file: path })
  }
  const record = library.record(id)
  const examples: ManifestExample[] = []
  let added = 0
  for (const example of style.examples) {
    const stored = library.example(id, example.id)
    if (!stored) continue
    let file = `${MATERIALS_DIR}${example.name}`
    if (example.source === 'added') {
      file = exampleFileName(added, example.name)
      added += 1
      entries.push({ hash: stored.hash, path: file })
    }
    examples.push({
      id: example.id,
      file,
      source: example.source,
      name: example.name,
      caption: example.caption,
      section: example.section,
      ...(example.counter ? { counter: true } : {}),
    })
  }
  const missing = entries.find((entry) => blobs.size(entry.hash) === null)
  if (missing) return { ok: false, error: copyOf(exporterCopy).fileMissing(missing.path) }
  const manifest: Manifest = {
    format: PACKAGE_FORMAT,
    formatVersion: PACKAGE_FORMAT_VERSION,
    id: style.id,
    name: style.name,
    brand: style.brand,
    cover: coverPath,
    version: style.version,
    exportedAt: Date.now(),
    usage: USAGE_FILE,
    examples,
    proposals: library.records(id),
    originals,
    curation: record,
  }
  const usage = usageMarkdown(
    style.name,
    sections.map((section) => ({
      id: section.id,
      name: localized(section.name),
      text: style.sections[section.id] ?? '',
    })),
  )
  const zip = new yazl.ZipFile()
  const options = { mtime: new Date(style.updatedAt), compress: false }
  zip.addBuffer(Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`), MANIFEST_FILE, options)
  zip.addBuffer(Buffer.from(usage), USAGE_FILE, options)
  if (manifest.proposals?.length) {
    const names = new Map(sections.map((section) => [section.id, localized(section.name)]))
    const markdown = proposalsMarkdown(style.name, manifest.proposals, (section) => names.get(section) ?? section)
    zip.addBuffer(Buffer.from(markdown), PROPOSALS_FILE, options)
  }
  if (record.entries.length || record.dropped.length || record.restored.length)
    zip.addBuffer(Buffer.from(curationMarkdown(style.name, record)), CURATION_FILE, options)
  for (const entry of entries) zip.addFile(blobs.file(entry.hash), entry.path, options)
  const size = await new Promise<number>((resolve) =>
    (zip.end as (options: object, done: (size: number) => void) => void)({}, (total) => resolve(total)),
  )
  return {
    ok: true,
    fileName: packageFileName(style.name),
    size: size >= 0 ? size : null,
    body: Readable.toWeb(zip.outputStream as Readable) as unknown as ReadableStream<Uint8Array>,
  }
}
