import { existsSync, mkdirSync, symlinkSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type {
  DeleteResponse,
  FileCardInfo,
  FileEntry,
  FileListResponse,
  FilesEvent,
  RefsResponse,
  TrashListResponse,
} from '../shared/project-files.ts'
import { hostPathOf, readableSegments, readTarget } from './file-listing.ts'
import { isInside } from './projects.ts'
import { startTestConsole, type TestConsole } from './test-console.ts'
import { addProject, makeVideoRepo, openEventClient, pairCookie, tempDir, writeText } from './testing.ts'

let c: TestConsole
let scratch: ReturnType<typeof tempDir>
let cookie: string
let id: string
let repo: string

beforeEach(async () => {
  scratch = tempDir()
  c = await startTestConsole({ home: scratch.dir })
  repo = makeVideoRepo(c.root, 'v/003_x')
  writeText(join(repo, 'video/out/final.mp4'), 'x'.repeat(5000))
  writeText(join(repo, 'references/录音 (样本).wav'), 'wav')
  writeText(join(repo, 'remotion/node_modules/x/index.js'), 'nope')
  writeText(join(repo, 'notes/a.html'), '<script>alert(1)</script>')
  writeText(join(repo, 'pack.zip'), 'zip')
  id = addProject(c, 'v/003_x')
  cookie = await pairCookie(c)
})

afterEach(async () => {
  await c.close()
  scratch.remove()
})

function get(path: string, headers: Record<string, string> = {}) {
  return fetch(`${c.origin}/api/projects/${id}/files/${path}`, { headers: { cookie, ...headers } })
}

function post(path: string, body: unknown) {
  return fetch(`${c.origin}/api/projects/${id}/files/${path}`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json', origin: c.origin },
    body: JSON.stringify(body),
  })
}

describe('读路径', () => {
  it('拒绝 ..、绝对路径、盘符、指到工程外的链接；Windows 另拒保留名和结尾的点', () => {
    for (const bad of ['../x', 'a/../../x', '/etc/passwd', 'C:\\x', '\\\\srv\\share\\x', '..\\x', 'a//b'])
      expect(readTarget(repo, bad).ok, bad).toBe(false)
    expect(readableSegments('a.txt:stream', 'win32')).toBeNull()
    expect(readableSegments('a.txt:stream', 'posix')).toEqual(['a.txt:stream'])
    expect(readableSegments('CON', 'win32')).toBeNull()
    expect(readableSegments('dir/nul.txt', 'win32')).toBeNull()
    expect(readableSegments('a./b', 'win32')).toBeNull()
    expect(readableSegments('CON', 'posix')).toEqual(['CON'])
    const winRoot = 'C:\\Users\\me\\Videos\\003 项目'
    for (const bad of ['..\\x', 'a\\..\\..\\x', 'D:x', 'C:\\Windows', '\\\\srv\\share', 'a/../../x', 'a:b'])
      expect(readableSegments(bad, 'win32'), bad).toBeNull()
    const inside = readableSegments('out/成片 v2.mp4', 'win32')
    expect(inside).not.toBeNull()
    const joined = hostPathOf(winRoot, inside ?? [], 'win32')
    expect(joined).toBe('C:\\Users\\me\\Videos\\003 项目\\out\\成片 v2.mp4')
    expect(isInside(joined, winRoot, 'win32')).toBe(true)
    expect(isInside('C:\\Users\\me\\Videos\\003 项目x\\a', winRoot, 'win32')).toBe(false)
    expect(isInside('c:\\users\\ME\\videos\\003 项目\\a', winRoot, 'win32')).toBe(true)
    mkdirSync(join(scratch.dir, 'elsewhere'))
    writeText(join(scratch.dir, 'elsewhere/secret.txt'), 'x')
    symlinkSync(join(scratch.dir, 'elsewhere'), join(repo, 'linked'))
    expect(readTarget(repo, 'linked/secret.txt').ok).toBe(false)
    expect(readTarget(repo, 'references/录音 (样本).wav').ok).toBe(true)
  })
})

describe('文件窗口的接口', () => {
  it('要会话；列目录带 ETag，没变回 304；链接指到工程外的标出来', async () => {
    expect((await fetch(`${c.origin}/api/projects/${id}/files/list`)).status).toBe(401)
    mkdirSync(join(scratch.dir, 'elsewhere'))
    symlinkSync(join(scratch.dir, 'elsewhere'), join(repo, 'linked'))
    const root = await get('list')
    expect(root.status).toBe(200)
    const list = (await root.json()) as FileListResponse
    const names = list.entries.map((entry) => entry.name)
    expect(names.slice(0, 2)).toEqual(['.dfs', 'notes'])
    expect(names).toContain('pack.zip')
    expect(list.entries.find((entry) => entry.name === '.dfs')?.hidden).toBe(true)
    expect(list.entries.find((entry) => entry.name === 'linked')).toMatchObject({ kind: 'link', outside: true })
    const again = await get('list', { 'if-none-match': root.headers.get('etag') ?? '' })
    expect(again.status).toBe(304)
    writeText(join(repo, 'new.txt'), 'n')
    expect((await get('list', { 'if-none-match': root.headers.get('etag') ?? '' })).status).toBe(200)
    expect((await get('list?dir=..')).status).toBe(404)
    expect((await get(`list?dir=${encodeURIComponent('linked')}`)).status).toBe(404)
  })

  it('一个目录最多列 2000 项并写明总数', async () => {
    for (let index = 0; index < 2005; index += 1) writeText(join(repo, `many/f${index}.txt`), '')
    const list = (await (await get('list?dir=many')).json()) as FileListResponse
    expect(list.entries).toHaveLength(2000)
    expect(list).toMatchObject({ total: 2005, truncated: true })
  })

  it('按名字搜，跳过 node_modules；按种类筛', async () => {
    const found = (await (await get(`search?q=${encodeURIComponent('录音')}`)).json()) as { entries: FileEntry[] }
    expect(found.entries.map((entry) => entry.path)).toEqual(['references/录音 (样本).wav'])
    const none = (await (await get('search?q=index')).json()) as { entries: FileEntry[] }
    expect(none.entries).toEqual([])
    const videos = (await (await get('search?q=&type=video')).json()) as { entries: FileEntry[] }
    expect(videos.entries.map((entry) => entry.path)).toEqual(['video/out/final.mp4'])
  })

  it('原文件：HTML 当文字、开放分段一次最多 2 MB、ETag 和 If-Range、能下载任何种类', async () => {
    const html = await get(`raw?path=${encodeURIComponent('notes/a.html')}`)
    expect(html.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect(html.headers.get('content-security-policy')).toBe('sandbox')
    const etag = html.headers.get('etag') ?? ''
    expect(etag).toMatch(/^W\//)
    expect((await get(`raw?path=${encodeURIComponent('notes/a.html')}`, { 'if-none-match': etag })).status).toBe(304)
    const big = Buffer.alloc(3 * 1024 * 1024, 1)
    writeText(join(repo, 'video/out/big.mp4'), big)
    const open = await get(`raw?path=${encodeURIComponent('video/out/big.mp4')}`, { range: 'bytes=100-' })
    expect(open.status).toBe(206)
    expect(open.headers.get('content-range')).toBe(`bytes 100-${100 + 2 * 1024 * 1024 - 1}/${big.length}`)
    expect((await open.arrayBuffer()).byteLength).toBe(2 * 1024 * 1024)
    const stale = await get(`raw?path=${encodeURIComponent('notes/a.html')}`, {
      range: 'bytes=1-6',
      'if-range': 'W/"old"',
    })
    expect(stale.status).toBe(200)
    const fresh = await get(`raw?path=${encodeURIComponent('notes/a.html')}`, { range: 'bytes=1-6', 'if-range': etag })
    expect(fresh.status).toBe(206)
    expect((await get('raw?path=pack.zip')).status).toBe(415)
    const download = await get(`raw?path=${encodeURIComponent('references/录音 (样本).wav')}&download=1`)
    expect(download.headers.get('content-type')).toBe('application/octet-stream')
    expect(download.headers.get('content-disposition')).toContain(
      `filename*=UTF-8''${encodeURIComponent('录音 (样本).wav')}`,
    )
    for (const bad of ['../x.txt', '%2e%2e/x.txt', '/etc/passwd', 'remotion/../../x'])
      expect((await get(`raw?path=${encodeURIComponent(decodeURIComponent(bad))}`)).status, bad).toBe(404)
  })

  it('新变化按上次看过算：看过清掉，事件流推目录和个数，另一条连接也收到看过', async () => {
    const url = `${c.origin.replace(/^http/, 'ws')}/api/projects/${id}/files/events`
    const first = await openEventClient<FilesEvent>(url, { cookie, origin: c.origin })
    await waitFor(() => first.messages.length >= 1)
    expect(first.messages[0]).toMatchObject({ type: 'snapshot', marks: {}, complete: true })
    const later = Date.now() + 5000
    writeText(join(repo, 'video/out/r2.mp4'), 'new')
    utimesSync(join(repo, 'video/out/r2.mp4'), later / 1000, later / 1000)
    await waitFor(() => first.messages.some((message) => message.type === 'changed'))
    const changed = first.messages.find((message) => message.type === 'changed')
    expect(changed).toMatchObject({ type: 'changed', dirs: expect.arrayContaining(['video/out']) })
    expect(JSON.stringify(changed).length).toBeLessThan(1024)
    const second = await openEventClient<FilesEvent>(url, { cookie, origin: c.origin })
    await waitFor(() => second.messages.length >= 1)
    expect(second.messages[0]).toMatchObject({ type: 'snapshot', marks: { 'video/out': { modified: 1 } } })
    const list = (await (await get('list?dir=video%2Fout')).json()) as FileListResponse
    expect(list.entries.find((entry) => entry.name === 'r2.mp4')?.mark).not.toBeNull()
    expect((await post('seen', { paths: ['video/out/r2.mp4'] })).status).toBe(200)
    await waitFor(() => second.messages.some((message) => message.type === 'seen'))
    expect(second.messages.find((message) => message.type === 'seen')).toMatchObject({
      paths: ['video/out/r2.mp4'],
      marks: { 'video/out': { added: 0, modified: 0 } },
    })
    const after = (await (await get('list?dir=video%2Fout')).json()) as FileListResponse
    expect(after.entries.find((entry) => entry.name === 'r2.mp4')?.mark).not.toBe('modified')
    expect((await post('seen', { paths: ['../x'] })).status).toBe(200)
    first.close()
    second.close()
  })
})

describe('改名、删除、回收区', () => {
  it('改名后记成看过；拒绝 .dfs、.git 和坏名字', async () => {
    const res = await post('rename', { path: 'pack.zip', name: '打包.zip' })
    expect(await res.json()).toEqual({ ok: true, path: '打包.zip' })
    expect(existsSync(join(repo, '打包.zip'))).toBe(true)
    expect(c.db.prepare('SELECT path FROM project_file_seen WHERE path = ?').get('打包.zip')).toBeTruthy()
    for (const path of ['.git/HEAD', '.dfs/x', '../x'])
      expect((await post('rename', { path, name: 'y' })).status, path).toBe(400)
    expect((await post('rename', { path: '打包.zip', name: 'a/b' })).status).toBe(400)
    expect((await post('rename', { path: 'nope.zip', name: 'b.zip' })).status).toBe(404)
  })

  it('删进回收区成一批，能恢复、彻底删除、清空；一轮在跑时回 409', async () => {
    const removed = (await (
      await post('delete', { paths: ['pack.zip', 'notes'], threadId: 't1' })
    ).json()) as DeleteResponse
    if (!removed.ok || !removed.batch) throw new Error('删除失败')
    expect(removed.batch.items.map((item) => item.path)).toEqual(['notes', 'pack.zip'])
    expect(existsSync(join(repo, 'pack.zip'))).toBe(false)
    const trash = (await (await get('trash')).json()) as TrashListResponse
    expect(trash.batches.map((batch) => batch.id)).toEqual([removed.batch.id])
    const restored = await post('trash/restore', { batch: removed.batch.id })
    expect(await restored.json()).toEqual({ ok: true, paths: ['notes', 'pack.zip'] })
    expect(existsSync(join(repo, 'notes/a.html'))).toBe(true)
    const again = (await (await post('delete', { paths: ['pack.zip'] })).json()) as DeleteResponse
    if (!again.ok || !again.batch) throw new Error('删除失败')
    expect((await post('trash/purge', { batch: again.batch.id })).status).toBe(200)
    await post('delete', { paths: ['notes'] })
    expect((await post('trash/empty', {})).status).toBe(200)
    expect(((await (await get('trash')).json()) as TrashListResponse).batches).toEqual([])
    expect((await post('delete', { paths: ['references'], permanent: true })).status).toBe(200)
    expect(existsSync(join(repo, 'references'))).toBe(false)
    c.conversations.filesBlocked = () => 'running'
    const busy = await post('delete', { paths: ['video'] })
    expect(busy.status).toBe(409)
    expect(await busy.json()).toMatchObject({ code: 'running' })
  })

  it('查引用列出写着路径的行；卡片带素材 ID', async () => {
    writeText(join(repo, 'remotion/src/S1.tsx'), "staticFile('clip.mp4')\n")
    writeText(join(repo, 'remotion/public/clip.mp4'), 'v')
    writeText(join(repo, '.dfs/assets.json'), '{"assets":[{"id":"ast_1","path":"remotion/public/clip.mp4"}]}\n')
    const refs = (await (await post('refs', { paths: ['remotion/public/clip.mp4'] })).json()) as RefsResponse
    expect(refs.complete).toBe(true)
    expect(refs.refs.map((ref) => ref.file)).toEqual(['.dfs/assets.json', 'remotion/src/S1.tsx'])
    const cards = (await (await post('cards', { paths: ['remotion/public/clip.mp4', 'nope'] })).json()) as {
      cards: FileCardInfo[]
    }
    expect(cards.cards).toEqual([expect.objectContaining({ path: 'remotion/public/clip.mp4', assetId: 'ast_1' })])
  })
})

async function waitFor(check: () => boolean, timeoutMs = 5000) {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('等太久')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}
