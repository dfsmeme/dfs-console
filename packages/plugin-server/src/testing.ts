import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { AssetBrief, AssetKind, AssetWords } from '@dfs/contracts'
import type { Shrinker } from './media.ts'

export const PROJECT_ID = 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8S9'
export const ASSET_A = 'ast_01ARYZ6S41TSV4RRFFQ69G5FAA'
export const ASSET_B = 'ast_01ARYZ6S41TSV4RRFFQ69G5FAB'
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

const made: string[] = []

export function tempDir(prefix = 'dfs-media-') {
  const dir = mkdtempSync(path.join(tmpdir(), prefix))
  made.push(dir)
  return dir
}

export function cleanTempDirs() {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
}

export function writeFile(root: string, rel: string, content: string | Buffer) {
  const file = path.join(root, rel)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
  return file
}

export class FakeLibrary {
  readonly assets = new Map<string, { brief: AssetBrief; localPath: string | null }>()
  readonly previews = new Set<string>()
  readonly words = new Map<string, AssetWords>()
  down = false

  addAsset(
    id: string,
    name: string,
    localPath: string | null = null,
    kind: AssetKind = 'image',
    duration: number | null = null,
  ) {
    const ext = localPath ? path.extname(localPath) : '.png'
    const brief = {
      id: id as AssetBrief['id'],
      name,
      kind,
      mimeType: ext === '.mp4' ? 'video/mp4' : 'image/png',
      size: 100,
      duration,
      width: 10,
      height: 10,
      projectId: null,
      uploadedAt: 1,
      hash: 'a'.repeat(64),
      ext,
      projectName: null,
      originalPlayable: true,
    }
    this.assets.set(id, { brief, localPath })
  }

  respond(url: URL, requests: string[], init?: RequestInit) {
    if (this.down) return new Response('not found', { status: 404 })
    const parts = url.pathname.split('/')
    if (url.pathname.endsWith('/api/assets/briefs')) {
      const { ids } = JSON.parse(String(init?.body)) as { ids: string[] }
      return Response.json({
        assets: Object.fromEntries(ids.map((id) => [id, this.assets.get(id)?.brief ?? null])),
      })
    }
    if (parts.at(-1) === 'frame') {
      requests.push(`${url.pathname}${url.search}`)
      if (!this.assets.has(parts.at(-2) as string)) return new Response(null, { status: 204 })
      return new Response(PNG, { headers: { 'content-type': 'image/jpeg' } })
    }
    if (parts.at(-1) === 'preview' || parts.at(-1) === 'file') {
      const id = parts.at(-2) as string
      const range = new Headers(init?.headers).get('range')
      requests.push(`${url.pathname} ${range ?? ''}`)
      if (!this.assets.has(id) || (parts.at(-1) === 'preview' && !this.previews.has(id)))
        return new Response(null, { status: 204 })
      return new Response('vid', {
        status: range ? 206 : 200,
        headers: { 'content-type': 'video/mp4', ...(range ? { 'content-range': 'bytes 0-2/3' } : {}) },
      })
    }
    if (parts.at(-1) === 'words') return Response.json(this.words.get(parts.at(-2) as string) ?? [])
    if (parts.at(-1) === 'content') {
      const found = this.assets.get(parts.at(-2) as string)
      return Response.json({ asset: found?.brief ?? null, localPath: found?.localPath ?? null })
    }
    if (url.pathname.endsWith('/api/health')) return Response.json({ ok: true, name: 'assets' })
    return new Response('not found', { status: 404 })
  }
}

export const SHRUNK = Buffer.from('RIFF0000WEBPshrunk')

export function pngOfSize(width: number, height: number) {
  const head = Buffer.from(PNG)
  head.writeUInt32BE(width, 16)
  head.writeUInt32BE(height, 20)
  return head
}

export function fakeShrinker() {
  const shrinks: { file: string; side: number }[] = []

  const shrinker: Shrinker = {
    async size(file) {
      const bytes = readFileSync(file)
      if (bytes.subarray(12, 16).toString('latin1') !== 'IHDR') return null
      return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
    },
    async shrink(file, side, out) {
      shrinks.push({ file, side })
      writeFileSync(out, SHRUNK)
      return true
    },
  }
  return { shrinks, shrinker }
}
