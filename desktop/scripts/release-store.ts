import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

export interface StoredAsset {
  name: string
  size: number
}

export interface DraftInfo {
  tag: string
  draft: boolean
  body: string
  assets: StoredAsset[]
}

export interface ReleaseStore {
  release(tag: string): DraftInfo
  download(tag: string, name: string, dir: string): string
  upload(tag: string, file: string): void
  setBody(tag: string, body: string): void
  publish(tag: string): void
}

export function githubStore(repo: string): ReleaseStore {
  const gh = (args: string[]) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return {
    release(tag) {
      const pages = JSON.parse(gh(['api', '--paginate', '--slurp', `repos/${repo}/releases?per_page=100`])) as {
        tag_name: string
        draft: boolean
        body: string | null
        assets: { name: string; size: number }[]
      }[][]
      const found = pages.flat().find((item) => item.tag_name === tag)
      if (!found) throw new Error(`${repo} 上没有 ${tag} 的发布（草稿也算）`)
      return {
        tag,
        draft: found.draft,
        body: found.body ?? '',
        assets: found.assets.map((asset) => ({ name: asset.name, size: asset.size })),
      }
    },
    download(tag, name, dir) {
      mkdirSync(dir, { recursive: true })
      gh(['release', 'download', tag, '-R', repo, '-p', name, '-D', dir, '--clobber'])
      return join(dir, name)
    },
    upload(tag, file) {
      gh(['release', 'upload', tag, file, '-R', repo, '--clobber'])
    },
    setBody(tag, body) {
      const dir = mkdtempSync(join(tmpdir(), 'dfs-release-body-'))
      try {
        const file = join(dir, 'body.md')
        writeFileSync(file, body)
        gh(['release', 'edit', tag, '-R', repo, '--notes-file', file])
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
    publish(tag) {
      gh(['release', 'edit', tag, '-R', repo, '--draft=false', '--latest'])
    },
  }
}

export function localStore(root: string): ReleaseStore {
  const meta = (tag: string) => join(root, `${tag}.json`)
  const files = (tag: string) => join(root, 'download', tag)
  const readMeta = (tag: string) => {
    if (!existsSync(meta(tag))) throw new Error(`假发布站上没有 ${tag}`)
    return JSON.parse(readFileSync(meta(tag), 'utf8')) as { draft: boolean; body: string; publishedAt?: string }
  }
  const writeMeta = (tag: string, value: object) => writeFileSync(meta(tag), `${JSON.stringify(value, null, 2)}\n`)
  return {
    release(tag) {
      const info = readMeta(tag)
      const dir = files(tag)
      const names = existsSync(dir) ? readdirSync(dir).sort() : []
      return {
        tag,
        draft: info.draft,
        body: info.body,
        assets: names.map((name) => ({ name, size: statSync(join(dir, name)).size })),
      }
    },
    download(tag, name, dir) {
      mkdirSync(dir, { recursive: true })
      const target = join(dir, name)
      copyFileSync(join(files(tag), name), target)
      return target
    },
    upload(tag, file) {
      mkdirSync(files(tag), { recursive: true })
      copyFileSync(file, join(files(tag), basename(file)))
    },
    setBody(tag, body) {
      writeMeta(tag, { ...readMeta(tag), body })
    },
    publish(tag) {
      writeMeta(tag, { ...readMeta(tag), draft: false, publishedAt: new Date().toISOString() })
    },
  }
}
