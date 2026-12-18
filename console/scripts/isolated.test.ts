import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, linkSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDataDir } from '../server/db.ts'
import { ProjectCreator } from '../server/project-creation.ts'
import { PROJECT_FILE, ProjectError, Projects } from '../server/projects.ts'
import { makeVideoRepo, tempDir, writeText } from '../server/testing.ts'
import { RELEASE_BUILD } from '../shared/edition.ts'
import { environment, instances, lock, runDir } from './isolated-data.ts'

const cli = async (...args: string[]) =>
  (await promisify(execFile)(process.execPath, [join(import.meta.dirname, 'isolated.ts'), ...args])).stdout
const runName = () => `test-${randomBytes(6).toString('hex')}`

describe.runIf(process.platform === 'linux')('Linux 联调实例', () => {
  let scratch: ReturnType<typeof tempDir>
  let name: string
  let source: string
  beforeEach(() => {
    scratch = tempDir()
    name = runName()
    source = makeVideoRepo(scratch.dir, '新品演示')
  })
  afterEach(() => {
    rmSync(runDir(name), { force: true, recursive: true })
    scratch.remove()
  })

  it('只复制工程，每台新建库、登录环境和 Git 仓库，拒绝登记另一台的目录', async () => {
    for (const file of [
      'secrets/key.js',
      'secrets.ts',
      'credentials.local.js',
      'session.md',
      'codex-home/notes.md',
      'pi/history.ts',
      '.env',
      '.git/config',
      '.dfs/history.md',
      'console.db',
      'credentials.json',
    ])
      writeText(join(source, file), 'private')
    writeText(join(source, 'remotion/src/main.ts'), 'source')
    symlinkSync(join(source, 'secrets'), join(source, 'shortcut'))
    const rows = await instances(name, source)
    for (const row of rows) {
      const dir = join(row.projects, '新品演示')
      expect(readFileSync(join(dir, 'remotion/src/main.ts'), 'utf8')).toBe('source')
      for (const file of [
        'secrets',
        'secrets.ts',
        'credentials.local.js',
        'session.md',
        'codex-home',
        'pi',
        '.env',
        '.dfs/history.md',
        'console.db',
        'credentials.json',
        'shortcut',
      ])
        expect(existsSync(join(dir, file))).toBe(false)
      expect(readFileSync(join(dir, '.git/config'), 'utf8')).not.toContain('private')
      const db = new DatabaseSync(join(row.data, 'console.db'))
      try {
        expect(db.prepare('SELECT * FROM threads').all()).toEqual([])
        const projects = new Projects(db, { isolatedRoot: row.projects })
        expect(projects.dirs()).toEqual([dir])
        expect(() => projects.add(source)).toThrow()
        expect(() => projects.add(rows.find((other) => other !== row)?.projects ?? '')).toThrow()
      } finally {
        db.close()
      }
      const env = environment(row, 'version')
      expect(env.HOME).toBe(row.home)
      expect(env.DFS_CONSOLE_TAILSCALE).toBe('off')
      for (const key of [
        'CODEX_HOME',
        'DFS_CONSOLE_TEST_CODEX_HOME',
        'OPENAI_API_KEY',
        'XDG_CONFIG_HOME',
        'SSH_AUTH_SOCK',
        'NODE_OPTIONS',
      ])
        expect(env[key]).toBeUndefined()
    }
    writeText(join(rows[0].projects, '新品演示/remotion/src/main.ts'), 'edited')
    expect(readFileSync(join(source, 'remotion/src/main.ts'), 'utf8')).toBe('source')
    expect(readFileSync(join(rows[1].projects, '新品演示/remotion/src/main.ts'), 'utf8')).toBe('source')
    expect(await instances(name)).toEqual(rows)
  }, 20000)

  it('添加、打开和重试新建前拒绝指向外面的工程目录和元数据', async () => {
    const root = join(scratch.dir, 'projects')
    const local = join(root, '001_copy')
    const outside = join(scratch.dir, 'outside')
    mkdirSync(local, { recursive: true })
    mkdirSync(outside)
    const db = openDataDir(join(scratch.dir, 'data'))
    try {
      const projects = new Projects(db, { isolatedRoot: root })
      const creator = new ProjectCreator({
        db,
        projects,
        newProjectsDir: () => root,
        run: async () => expect.fail('不得在外部工程执行脚手架'),
      })
      symlinkSync(outside, join(local, '.dfs'))
      expect(() => projects.add(local)).toThrow(ProjectError)
      expect(existsSync(join(outside, 'project.json'))).toBe(false)
      unlinkSync(join(local, '.dfs'))
      const { id } = projects.add(local)
      expect(projects.resolve(id).dir).toBe(local)
      unlinkSync(join(local, PROJECT_FILE))
      linkSync(join(source, PROJECT_FILE), join(local, PROJECT_FILE))
      expect(() => projects.resolve(id)).toThrow(ProjectError)
      expect(() => projects.list()).toThrow(ProjectError)
      expect(() => new Projects(db, { isolatedRoot: root })).toThrow(ProjectError)
      symlinkSync(source, join(root, '002_retry'))
      await expect(creator.retry('002_retry')).rejects.toMatchObject({ status: 400 })
      renameSync(root, join(scratch.dir, 'saved'))
      symlinkSync(outside, root)
      await expect(creator.create({ number: '003', slug: 'new', engine: 'hyperframes' })).rejects.toThrow(ProjectError)
      expect(existsSync(join(outside, '003_new'))).toBe(false)
    } finally {
      db.close()
    }
  })

  it('同轮互斥，两轮端口和路径不重叠，不能换工程、串目录或越界清除', async () => {
    const other = runName()
    const release = await lock(runDir(name))
    try {
      await expect(lock(runDir(name))).rejects.toThrow(/Busy/)
      const rows = (await Promise.all([instances(name, source), instances(other, source)])).flat()
      for (const key of ['port', 'host', 'name', 'data', 'projects', 'home'] as const)
        expect(new Set(rows.map((r) => r[key])).size).toBe(6)
      await expect(instances(name, scratch.dir)).rejects.toThrow()
      expect(() => runDir('../other')).toThrow()
      const saved = `${rows[0].data}-saved`
      renameSync(rows[0].data, saved)
      symlinkSync(rows[1].data, rows[0].data)
      await expect(instances(name)).rejects.toThrow(/Unsafe isolated path/)
      unlinkSync(rows[0].data)
      renameSync(saved, rows[0].data)
      const file = join(runDir(name), 'run.json')
      const record = JSON.parse(readFileSync(file, 'utf8'))
      record.ports[0] = record.ports[1]
      writeText(file, JSON.stringify(record))
      await expect(instances(name)).rejects.toThrow(/Wrong isolated run/)
    } finally {
      release()
      rmSync(runDir(other), { force: true, recursive: true })
    }
  }, 20000)

  it.runIf(!RELEASE_BUILD)(
    '端口冲突时收回本次进程，不动占用者，恢复后原设备可接着用',
    async () => {
      const [a, b] = await instances(name, source)
      const owner = createServer((_req, res) => res.end('owner'))
      await new Promise<void>((done, fail) => owner.once('error', fail).listen(b.port, b.host, done))
      try {
        await expect(cli('up', name)).rejects.toThrow(/-b: startup failed/)
        expect(await (await fetch(b.origin)).text()).toBe('owner')
        await expect(fetch(a.origin)).rejects.toThrow()
        await cli('restart', name, 'a')
        expect((await fetch(`${a.origin}/api/session`, { headers: { connection: 'close' } })).status).toBe(401)
        const link = new URL((await cli('pair', name, 'a')).trim().split(' ')[1])
        const token = new URLSearchParams(link.hash.slice(1)).get('token')
        const res = await fetch(`${a.origin}/api/pair`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', connection: 'close' },
          body: JSON.stringify({ token }),
        })
        const cookie = res.headers.get('set-cookie')?.split(';')[0] ?? ''
        const session = async () =>
          (await fetch(`${a.origin}/api/session`, { headers: { cookie, connection: 'close' } })).json()
        const info = await session()
        expect(info).toMatchObject({ host: { name: a.name, version: expect.stringContaining('.ui-') } })
        await cli('restart', name, 'a')
        expect(await session()).toEqual(info)
        await cli('stop', name)
        await expect(fetch(a.origin)).rejects.toThrow()
      } finally {
        owner.closeAllConnections()
        owner.close()
        await cli('clear', name)
      }
      expect(existsSync(runDir(name))).toBe(false)
    },
    180000,
  )
})
