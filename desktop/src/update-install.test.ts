import { createHash } from 'node:crypto'
import {
  chmodSync,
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
import { join, relative } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { databaseFiles, databaseVersions, dataCompatible, readUserVersion } from '@dfs/updater/data'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  type InstallRecord,
  keepLeftover,
  powerShellCommand,
  readInstallFile,
  readInstallResult,
  removeLeftovers,
  removePrevious,
  rollbackAppImage,
  startupCase,
  swapAppImage,
  UPDATE_FAILED_FLAG,
  updateFailedCode,
  windowsInstallerArgs,
  windowsInstallScript,
  windowsPreviousOf,
  windowsRollbackScript,
  writeInstallFile,
} from './update-install.ts'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dfs-install-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

const NEW = 'dfs-console-0.2.0-release-x86_64.AppImage'

function record(patch: Partial<InstallRecord> = {}): InstallRecord {
  return {
    from: '0.1.0',
    to: '0.2.0',
    at: 1,
    kind: 'appimage',
    app: join(dir, 'old.AppImage'),
    target: join(dir, 'old.AppImage'),
    previous: join(dir, 'old.AppImage.previous'),
    databases: {},
    ...patch,
  }
}

function db(file: string, version: number) {
  mkdirSync(join(file, '..'), { recursive: true })
  const handle = new DatabaseSync(file)
  handle.exec('PRAGMA journal_mode = WAL')
  handle.exec('CREATE TABLE IF NOT EXISTS t (x)')
  handle.exec(`PRAGMA user_version = ${version}`)
  return handle
}

describe('换 AppImage 时留着旧程序', () => {
  it('文件名带旧版本号的换成新名字，旧的改名成 .previous', () => {
    const old = join(dir, 'dfs-console-0.1.0-release-x86_64.AppImage')
    writeFileSync(old, 'old')
    const downloaded = join(dir, 'dl', NEW)
    mkdirSync(join(dir, 'dl'))
    writeFileSync(downloaded, 'new')
    const swapped = swapAppImage({ appImage: old, current: '0.1.0', downloaded })
    expect(swapped).toEqual({ target: join(dir, NEW), previous: `${old}.previous` })
    expect(readFileSync(swapped.target, 'utf8')).toBe('new')
    expect(statSync(swapped.target).mode & 0o111).toBeTruthy()
    expect(readFileSync(swapped.previous, 'utf8')).toBe('old')
    expect(existsSync(old)).toBe(false)
    expect(existsSync(downloaded)).toBe(false)
  })

  it('改过名字的原地换，旧的同样留着', () => {
    const mine = join(dir, 'DFS.AppImage')
    writeFileSync(mine, 'old')
    const downloaded = join(dir, NEW)
    writeFileSync(downloaded, 'new')
    const swapped = swapAppImage({ appImage: mine, current: '0.1.0', downloaded })
    expect(swapped.target).toBe(mine)
    expect(readFileSync(mine, 'utf8')).toBe('new')
    expect(readFileSync(`${mine}.previous`, 'utf8')).toBe('old')
  })

  it('换回：把 .previous 改回原名，新名字的删掉；新版核验过后删掉旧程序', () => {
    const old = join(dir, 'dfs-console-0.1.0-release-x86_64.AppImage')
    writeFileSync(old, 'old')
    const downloaded = join(dir, NEW)
    writeFileSync(downloaded, 'new')
    const swapped = swapAppImage({ appImage: old, current: '0.1.0', downloaded })
    const done = record({ app: old, ...swapped })
    expect(rollbackAppImage(done)).toBe(old)
    expect(readFileSync(old, 'utf8')).toBe('old')
    expect(existsSync(swapped.target)).toBe(false)
    expect(() => rollbackAppImage(done)).toThrow('旧程序不在了')
    writeFileSync(swapped.previous, 'old')
    removePrevious(done)
    expect(existsSync(swapped.previous)).toBe(false)
  })

  it('目录写不进去：写明没权限，旧程序原样不动', () => {
    const apps = join(dir, 'apps')
    mkdirSync(apps)
    const old = join(apps, 'DFS.AppImage')
    writeFileSync(old, 'old')
    const downloaded = join(dir, NEW)
    writeFileSync(downloaded, 'new')
    chmodSync(apps, 0o500)
    try {
      expect(() => swapAppImage({ appImage: old, current: '0.1.0', downloaded })).toThrow('没有权限')
      expect(readFileSync(old, 'utf8')).toBe('old')
      expect(existsSync(downloaded)).toBe(true)
    } finally {
      chmodSync(apps, 0o700)
    }
  })
})

describe('库的版本和数据兼容', () => {
  it('读数据目录里工作台和各插件的库，含没合进主文件的 WAL', () => {
    const consoleDb = db(join(dir, 'console.db'), 5)
    const assets = db(join(dir, 'data', 'assets', 'assets.db'), 3)
    writeFileSync(join(dir, 'data', 'assets', 'notes.txt'), 'x')
    mkdirSync(join(dir, 'data', 'editor', 'abc'), { recursive: true })
    expect(databaseFiles(dir)).toEqual(['console.db', 'data/assets/assets.db'])
    expect(databaseVersions(dir)).toEqual({ 'console.db': 5, 'data/assets/assets.db': 3 })
    consoleDb.close()
    assets.close()
  })

  it('读不了的库记成 -1，不出错', () => {
    writeFileSync(join(dir, 'console.db'), 'not sqlite at all, just text that is long enough to be a header')
    expect(databaseVersions(dir)).toEqual({ 'console.db': -1 })
  })
})

function filesOf(root: string) {
  const found: Record<string, string> = {}
  const walk = (at: string) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, entry.name)
      if (entry.isDirectory()) walk(path)
      else
        found[relative(root, path)] = entry.name.endsWith('-shm')
          ? 'shared-memory index'
          : createHash('sha256').update(readFileSync(path)).digest('hex')
    }
  }
  walk(root)
  return found
}

function decide(dataDir: string, before: Record<string, number>, read?: (file: string) => number) {
  const files = filesOf(dataDir)
  const verdict = dataCompatible(before, databaseVersions(dataDir, read))
  expect(filesOf(dataDir)).toEqual(files)
  return verdict
}

describe('新版启动失败时换不换回旧程序', () => {
  it('版本不变：换回', () => {
    const consoleDb = db(join(dir, 'console.db'), 5)
    const assets = db(join(dir, 'data', 'assets', 'assets.db'), 3)
    const before = databaseVersions(dir)
    expect(decide(dir, before)).toEqual({ compatible: true, newer: [], missing: [], unreadable: [] })
    consoleDb.close()
    assets.close()
  })

  it('版本升高：不换回，列出哪个库', () => {
    const consoleDb = db(join(dir, 'console.db'), 5)
    const before = databaseVersions(dir)
    consoleDb.exec('PRAGMA user_version = 6')
    expect(decide(dir, before)).toEqual({ compatible: false, newer: ['console.db'], missing: [], unreadable: [] })
    consoleDb.close()
  })

  it('首次无库：装之前、之后都没有库，换回；新版建了空库也换回，建了带版本的库不换回', () => {
    expect(decide(dir, {})).toEqual({ compatible: true, newer: [], missing: [], unreadable: [] })
    const empty = new DatabaseSync(join(dir, 'console.db'))
    empty.close()
    expect(decide(dir, {}).compatible).toBe(true)
    const created = db(join(dir, 'data', 'assets', 'assets.db'), 2)
    expect(decide(dir, {})).toEqual({
      compatible: false,
      newer: ['data/assets/assets.db'],
      missing: [],
      unreadable: [],
    })
    created.close()
  })

  it('装之前有的库不见了：不换回，剩下的文件不动', () => {
    const consoleDb = db(join(dir, 'console.db'), 5)
    const assets = db(join(dir, 'data', 'assets', 'assets.db'), 3)
    const before = databaseVersions(dir)
    assets.close()
    rmSync(join(dir, 'data', 'assets'), { recursive: true })
    expect(decide(dir, before)).toEqual({
      compatible: false,
      newer: [],
      missing: ['data/assets/assets.db'],
      unreadable: [],
    })
    consoleDb.close()
  })

  it('库坏了读不出：不换回，坏文件原样留着', () => {
    const consoleDb = db(join(dir, 'console.db'), 5)
    const before = databaseVersions(dir)
    consoleDb.close()
    rmSync(join(dir, 'console.db-wal'), { force: true })
    rmSync(join(dir, 'console.db-shm'), { force: true })
    writeFileSync(join(dir, 'console.db'), 'not sqlite at all, just text that is long enough to be a header')
    expect(decide(dir, before)).toEqual({ compatible: false, newer: [], missing: [], unreadable: ['console.db'] })
  })

  it('库被占着读不出：不换回', () => {
    const file = join(dir, 'console.db')
    const holder = new DatabaseSync(file)
    holder.exec('CREATE TABLE t (x); PRAGMA user_version = 5')
    const before = databaseVersions(dir)
    holder.exec('BEGIN EXCLUSIVE; INSERT INTO t VALUES (1)')
    expect(decide(dir, before, (path) => readUserVersion(path, 50))).toEqual({
      compatible: false,
      newer: [],
      missing: [],
      unreadable: ['console.db'],
    })
    holder.exec('ROLLBACK')
    holder.close()
  })

  it('装之前就读不出版本：不推定兼容，不换回', () => {
    writeFileSync(join(dir, 'console.db'), 'not sqlite at all, just text that is long enough to be a header')
    const before = databaseVersions(dir)
    expect(before).toEqual({ 'console.db': -1 })
    expect(decide(dir, before).unreadable).toEqual(['console.db'])
  })
})

describe('启动时看上次装到哪一步', () => {
  it('跑的是新版本：核验；还是旧版本：没装上，带退出码；别的版本：清掉记录', () => {
    expect(startupCase(null, '0.2.0', null)).toEqual({ kind: 'none' })
    expect(startupCase(record(), '0.2.0', null).kind).toBe('verify')
    expect(startupCase(record(), '0.1.0', '2')).toMatchObject({ kind: 'not-installed', code: '2' })
    expect(startupCase(record(), '0.3.0', null).kind).toBe('stale')
  })

  it('记录文件存取；坏了当作没有', () => {
    const file = join(dir, 'desktop', 'update-install.json')
    expect(readInstallFile(file)).toEqual({ record: null, outcome: null, skip: null, announce: false, leftovers: [] })
    const outcome = {
      kind: 'rolled-back' as const,
      from: '0.1.0',
      to: '0.2.0',
      at: 5,
      reason: '服务退出了（1）',
      backups: null,
      log: '/l',
    }
    writeInstallFile(file, {
      record: record({ databases: { 'console.db': 4 } }),
      outcome,
      skip: '0.2.0',
      announce: true,
      leftovers: ['/apps/a.AppImage.previous'],
    })
    expect(readInstallFile(file)).toEqual({
      record: record({ databases: { 'console.db': 4 } }),
      outcome,
      skip: '0.2.0',
      announce: true,
      leftovers: ['/apps/a.AppImage.previous'],
    })
    expect(statSync(file).mode & 0o077).toBe(0)
    writeFileSync(file, '{')
    expect(readInstallFile(file).record).toBeNull()
    expect(readInstallResult(join(dir, 'none.txt'))).toBeNull()
    writeFileSync(join(dir, 'r.txt'), '3\r\n')
    expect(readInstallResult(join(dir, 'r.txt'))).toBe('3')
  })
})

describe('没换回时留下的旧程序', () => {
  it('记着；下一次核验过时一起删掉，删不掉的接着记', () => {
    const apps = join(dir, 'apps')
    mkdirSync(apps)
    const first = join(apps, 'dfs-console-0.1.0-release-x86_64.AppImage.previous')
    const second = join(apps, 'dfs-console-0.2.0-release-x86_64.AppImage.previous')
    writeFileSync(first, 'old')
    writeFileSync(second, 'older')
    const file = readInstallFile(join(dir, 'none.json'))
    keepLeftover(file, first)
    keepLeftover(file, first)
    keepLeftover(file, second)
    expect(file.leftovers).toEqual([first, second])
    chmodSync(apps, 0o500)
    try {
      removeLeftovers(file)
      expect(file.leftovers).toEqual([first, second])
    } finally {
      chmodSync(apps, 0o700)
    }
    removeLeftovers(file)
    expect(existsSync(first)).toBe(false)
    expect(existsSync(second)).toBe(false)
    expect(file.leftovers).toEqual([])
  })
})

describe('Windows 的安装和换回', () => {
  const installer = "C:\\Users\\张三 O'Neil\\.dfs-console\\desktop\\updates\\dfs-console-0.2.0-release-x64.exe"
  const app = "C:\\Users\\张三 O'Neil\\AppData\\Local\\Programs\\DFS Console\\DFS Console.exe"
  const result = "C:\\Users\\张三 O'Neil\\.dfs-console\\desktop\\update-install-result.txt"

  it('旧程序目录是安装目录加 .previous', () => {
    expect(windowsPreviousOf(app)).toBe("C:\\Users\\张三 O'Neil\\AppData\\Local\\Programs\\DFS Console.previous")
  })

  it('退出时装：等旧程序退出、拷一份旧安装目录、静默装、不重新打开；装不上把旧目录换回来', () => {
    const script = windowsInstallScript({ installer, app, result, pid: 4321, relaunch: false })
    expect(script).toContain("$installer='C:\\Users\\张三 O''Neil\\.dfs-console")
    expect(script).toContain("$dir='C:\\Users\\张三 O''Neil\\AppData\\Local\\Programs\\DFS Console'")
    expect(script).toContain("$prev='C:\\Users\\张三 O''Neil\\AppData\\Local\\Programs\\DFS Console.previous'")
    expect(script).toContain('Wait-Process -Id 4321 -Timeout 60')
    expect(script).toContain('Copy-Item -LiteralPath $dir -Destination $prev -Recurse -Force}catch{$code=-2}')
    expect(script).toContain(
      "-ArgumentList '/S','--updated' -PassThru;$null=$p.Handle;$p.WaitForExit();$code=$p.ExitCode",
    )
    expect(script).not.toContain('--force-run')
    expect(script).toContain('if($code -ne 0 -and $code -ne -2){try{if(Test-Path -LiteralPath $dir)')
    expect(script).toContain('Rename-Item -LiteralPath $prev -NewName (Split-Path -Leaf $dir)')
    expect(script).toContain('Set-Content -LiteralPath $result -Value $code')
    expect(script).not.toContain('Start-Process -FilePath $app')
    expect(script.indexOf('Wait-Process')).toBeLessThan(script.indexOf('Copy-Item'))
    expect(script.indexOf('Copy-Item')).toBeLessThan(script.indexOf('Start-Process -FilePath $installer'))
  })

  it('手动"重启并更新"和打开时装：装完自己打开；装不上打开旧程序并带上退出码', () => {
    const script = windowsInstallScript({ installer, app, result, pid: 1, relaunch: true })
    expect(windowsInstallerArgs(true)).toEqual(['/S', '--updated', '--force-run'])
    expect(script).toContain("-ArgumentList '/S','--updated','--force-run' -PassThru")
    expect(script).toContain(
      `if($code -ne 0){Start-Process -FilePath $app -ArgumentList ('${UPDATE_FAILED_FLAG}='+$code)}`,
    )
  })

  it('新版核验没过、数据兼容：等新程序退出，把旧目录换回来再打开', () => {
    const script = windowsRollbackScript({ app, pid: 99 })
    expect(script).toContain('Wait-Process -Id 99')
    expect(script).toContain('Remove-Item -LiteralPath $dir -Recurse -Force};Rename-Item -LiteralPath $prev')
    expect(script.endsWith('Start-Process -FilePath $app')).toBe(true)
  })

  it('用系统的 PowerShell 跑，脚本按 UTF-16 编码传', () => {
    const script = windowsRollbackScript({ app, pid: 99 })
    const command = powerShellCommand(script, { SystemRoot: 'C:\\Windows' })
    expect(command.file).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
    expect(Buffer.from(command.args.at(-1) as string, 'base64').toString('utf16le')).toContain(script)
  })

  it('装不上时原来的程序读出退出码', () => {
    expect(updateFailedCode(['dfs-console.exe', '--update-failed=2'])).toBe('2')
    expect(updateFailedCode(['dfs-console.exe', '--update-failed'])).toBe('?')
    expect(updateFailedCode(['dfs-console.exe'])).toBeNull()
  })
})
