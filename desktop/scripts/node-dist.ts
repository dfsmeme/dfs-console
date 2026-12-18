import { createHash } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseShasums } from './server-package-plan.ts'

export async function sha256(file: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

async function download(url: string, file: string) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`下载失败 ${response.status}：${url}`)
  writeFileSync(file, Buffer.from(await response.arrayBuffer()))
}

export function nodeCacheDir(desktopDir: string, nodeVersion: string) {
  return join(desktopDir, 'build', 'cache', `node-${nodeVersion}`)
}

export async function verifiedNodeArchive(cacheDir: string, nodeVersion: string, fileName: string) {
  const archive = join(cacheDir, fileName)
  const base = `https://nodejs.org/dist/${nodeVersion}`
  mkdirSync(cacheDir, { recursive: true })
  const sums = join(cacheDir, 'SHASUMS256.txt')
  if (!existsSync(sums)) await download(`${base}/SHASUMS256.txt`, sums)
  const expected = parseShasums(readFileSync(sums, 'utf8')).get(fileName)
  if (!expected) throw new Error(`SHASUMS256.txt 里没有 ${fileName}`)
  if (!existsSync(archive) || (await sha256(archive)) !== expected) {
    console.log(`下载 Node：${base}/${fileName}`)
    await download(`${base}/${fileName}`, archive)
  }
  const actual = await sha256(archive)
  if (actual !== expected) {
    rmSync(archive, { force: true })
    throw new Error(`Node 的压缩包校验不对：${actual}，应为 ${expected}`)
  }
  return archive
}
