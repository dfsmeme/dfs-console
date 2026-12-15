import { createHash } from 'node:crypto'
import type { Stats } from 'node:fs'
import { lstat, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { ASSET_API, ASSETS_PLUGIN_ID, AssetContent } from '@dfs/contracts'
import type { HostClient } from '../host-client.ts'
import type { FileHashes } from '../project-assets.ts'
import { resolvePublicPath } from '../static.ts'
import type { Prober } from './manager.ts'

export type FindPreview = (file: string, info: Stats) => Promise<string | null>

export function libraryPreview(host: HostClient, repo: string, hashes: FileHashes): FindPreview {
  return async (file, info) => {
    const key = path.relative(repo, file).split(path.sep).join('/')
    const hash = await hashes.sha256(key, file, info)
    const content = AssetContent.parse(
      await host.json(null, ASSETS_PLUGIN_ID, ASSET_API.contentByHash(hash), {
        signal: AbortSignal.timeout(2500),
      }),
    )
    return content.asset?.hash === hash && content.previewPath && path.isAbsolute(content.previewPath)
      ? content.previewPath
      : null
  }
}

function identity(info: Stats) {
  return [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs].join(':')
}

interface Video {
  rel: string
  source: string
  file: string
  output: string
  borrowed: boolean
}

export class VideoPreviews {
  private readonly versions = new Map<string, Video>()

  async select(publicDir: string, rel: string, own: string | null, find: FindPreview | undefined, probe: Prober) {
    const resolved = await resolvePublicPath(publicDir, rel.split('/').map(encodeURIComponent).join('/'))
    if (!resolved.ok) return null
    const before = await stat(resolved.file)
    const source = identity(before)
    const file = own ?? (await find?.(resolved.file, before))
    if (!file) return null
    const info = await lstat(file)
    if (!info.isFile() || !info.size || (await realpath(file)) !== path.resolve(file)) return null
    if (!own && (await probe(file))?.codec !== 'h264') return null
    if (source !== identity(await stat(resolved.file))) return null
    const output = identity(info)
    const digest = createHash('sha256')
      .update(JSON.stringify([resolved.file, source, file, output]))
      .digest('hex')
    const version = `${own ? 'editor' : 'asset'}-${digest}`
    this.versions.set(version, { rel, source, file, output, borrowed: !own })
    return version
  }

  async resolve(rel: string, sourceFile: string, version: string) {
    const video = this.versions.get(version)
    if (!video || video.rel !== rel) return null
    const source = await stat(sourceFile).catch(() => null)
    if (!source || identity(source) !== video.source) return null
    return { file: video.file, borrowed: video.borrowed, matches: (info: Stats) => identity(info) === video.output }
  }
}
