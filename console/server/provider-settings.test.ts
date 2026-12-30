import { chmodSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ConsoleEvent, ProvidersResponse, SettingResponse, SettingsSnapshot } from '../shared/api.ts'
import { CLAUDE_SUBSCRIPTION } from '../shared/edition.ts'
import { tokenizeCliArgs } from './agents/cli-args.ts'
import { ProviderRegistry } from './agents/registry.ts'
import { CLAUDE_AUTH_MODE_KEY, CLAUDE_CREDENTIALS_KEY, credentialSecretName } from './claude-auth-settings.ts'
import { openDataDir } from './db.ts'
import {
  checkAutoCompactWindow,
  checkCommand,
  checkConfigDir,
  defineProviderSettings,
  ProviderConfigs,
  secretName,
  wireProviderSettings,
} from './provider-settings.ts'
import { SecretStore } from './secrets.ts'
import { type Env, Settings } from './settings.ts'
import { startTestConsole, type TestConsole } from './test-console.ts'
import {
  addProject,
  FakeProvider,
  makeVideoRepo,
  openEventClient,
  pairCookie,
  tempDir,
  until,
  writeText,
} from './testing.ts'

const SECRET = 'sk-ant-test-0123456789-secret'

const cleanups: (() => unknown)[] = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

function scratch() {
  const dir = tempDir('dfs-provider-settings-')
  cleanups.push(dir.remove)
  return dir.dir
}

function local(env: Env = {}) {
  const dir = scratch()
  const db = openDataDir(join(dir, 'data'))
  cleanups.push(() => db.close())
  const settings = new Settings({ db, env })
  const secrets = new SecretStore(join(dir, 'data', 'secrets'))
  defineProviderSettings(settings, { secrets, home: dir })
  const configs = new ProviderConfigs({ settings, secrets, env, home: dir })
  return { dir, db, settings, secrets, configs }
}

async function start() {
  const c = await startTestConsole({ providers: [new FakeProvider()] })
  cleanups.push(c.close)
  const cookie = await pairCookie(c)
  return { c, cookie }
}

function client(c: TestConsole, cookie: string) {
  const text = async (path: string) => (await fetch(`${c.origin}${path}`, { headers: { cookie } })).text()
  const post = async (path: string, body?: unknown) => {
    const res = await fetch(`${c.origin}${path}`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: res.status, text: await res.text() }
  }
  const setting = async (key: string, value: unknown, revisions?: string[]) => {
    const res = await post(`/api/settings/${key}`, { value, revisions })
    return { status: res.status, text: res.text, body: JSON.parse(res.text) as SettingResponse }
  }
  return { text, post, setting }
}

function storedRows(c: TestConsole) {
  return JSON.stringify(c.db.prepare('SELECT key, value FROM settings').all())
}

describe('敏感值', () => {
  it('单独存进 secrets/（目录 0700、文件 0600），不进 settings 表、接口和事件', async () => {
    const { c, cookie } = await start()
    const api = client(c, cookie)
    const events = await openEventClient<ConsoleEvent>(`${c.origin}/api/events`, { cookie })
    cleanups.push(events.close)
    const saved = await api.setting('providers.claude.environment', [
      { name: 'ANTHROPIC_API_KEY', sensitive: true, value: SECRET },
      { name: 'ANTHROPIC_BASE_URL', sensitive: false, value: 'https://proxy.test' },
    ])
    expect(saved.status).toBe(200)
    expect(saved.body).toMatchObject({
      ok: true,
      setting: {
        value: [
          { name: 'ANTHROPIC_API_KEY', sensitive: true },
          { name: 'ANTHROPIC_BASE_URL', sensitive: false, value: 'https://proxy.test' },
        ],
      },
    })
    expect(saved.text).not.toContain(SECRET)
    expect(await api.text('/api/settings')).not.toContain(SECRET)
    expect(storedRows(c)).not.toContain(SECRET)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(events.messages.some((event) => event.type === 'settings')).toBe(true)
    expect(JSON.stringify(events.messages)).not.toContain(SECRET)
    const file = join(c.secrets.dir, secretName('claude', 'ANTHROPIC_API_KEY'))
    expect(readFileSync(file, 'utf8')).toBe(SECRET)
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(statSync(c.secrets.dir).mode & 0o777).toBe(0o700)
    expect(c.providerConfigs.session('claude').env).toMatchObject({
      ANTHROPIC_API_KEY: SECRET,
      ANTHROPIC_BASE_URL: 'https://proxy.test',
    })
  })

  it('不带值就沿用存的；没存过又没带值不存；改名、改成明文、删掉、恢复默认都删掉存的值', async () => {
    const { c, cookie } = await start()
    const api = client(c, cookie)
    const key = 'providers.codex.environment'
    const file = (name: string) => join(c.secrets.dir, secretName('codex', name))
    await api.setting(key, [{ name: 'OPENAI_API_KEY', sensitive: true, value: SECRET }])
    expect((await api.setting(key, [{ name: 'OPENAI_API_KEY', sensitive: true }])).body).toMatchObject({ ok: true })
    expect(readFileSync(file('OPENAI_API_KEY'), 'utf8')).toBe(SECRET)

    const renamed = await api.setting(key, [{ name: 'OPENAI_KEY', sensitive: true }])
    expect(renamed.body).toEqual({ ok: false, error: '敏感变量 OPENAI_KEY 需填写值' })
    expect(readFileSync(file('OPENAI_API_KEY'), 'utf8')).toBe(SECRET)

    await api.setting(key, [{ name: 'OPENAI_KEY', sensitive: true, value: 'second' }])
    expect(readdirSync(c.secrets.dir).filter((name) => !name.startsWith('.'))).toEqual([
      secretName('codex', 'OPENAI_KEY'),
    ])

    await api.setting(key, [{ name: 'OPENAI_KEY', sensitive: false, value: 'plain' }])
    expect(readdirSync(c.secrets.dir)).toEqual([])
    expect(c.providerConfigs.session('codex').env.OPENAI_KEY).toBe('plain')

    await api.setting(key, [{ name: 'TOKEN', sensitive: true, value: SECRET }])
    expect((await api.post(`/api/settings/${key}/reset`)).status).toBe(200)
    expect(readdirSync(c.secrets.dir)).toEqual([])
    expect(c.providerConfigs.session('codex').env).not.toHaveProperty('TOKEN')
  })

  it('带着旧的修订号就不存，连同最新的一起退回；换了敏感值修订号就变，看不出值', async () => {
    const { c, cookie } = await start()
    const api = client(c, cookie)
    const key = 'providers.codex.environment'
    const token = (value?: string) => ({ name: 'TOKEN', sensitive: true, ...(value ? { value } : {}) })
    const plain = { name: 'PLAIN', sensitive: false, value: '1' }
    const revisions = (body: SettingResponse) => body.setting?.revisions ?? []

    const first = await api.setting(key, [token(SECRET), plain], [])
    const kept = await api.setting(key, [token(), plain], revisions(first.body))
    expect(revisions(kept.body)).toEqual(revisions(first.body))
    const second = await api.setting(key, [token('second'), plain], revisions(first.body))
    expect(second.body.ok).toBe(true)
    expect(revisions(second.body)[0]).not.toBe(revisions(first.body)[0])
    expect(revisions(second.body)[1]).toBe(revisions(first.body)[1])

    const stale = await api.setting(key, [token('third')], revisions(first.body))
    expect(stale.body).toMatchObject({ ok: false, setting: { value: [token(), plain] } })
    expect(revisions(stale.body)).toEqual(revisions(second.body))
    expect(stale.text).not.toContain('second')
    expect(c.providerConfigs.session('codex').env).toMatchObject({ TOKEN: 'second', PLAIN: '1' })
    expect((await api.setting(key, [plain])).body.ok).toBe(true)
  })

  it('每个变量带着最近写它的那次保存的标识；没动的保留原来的，别处改过就换掉', async () => {
    const { c, cookie } = await start()
    const api = client(c, cookie)
    const key = 'providers.codex.environment'
    const token = (value?: string) => ({ name: 'TOKEN', sensitive: true, ...(value ? { value } : {}) })
    const plain = { name: 'PLAIN', sensitive: false, value: '1' }
    const authors = async (value: unknown, attempt?: string) => {
      const { text } = await api.post(`/api/settings/${key}`, { value, attempt })
      return (JSON.parse(text) as SettingResponse).setting?.savedBy
    }
    expect(await authors([token(SECRET)], 'first')).toEqual(['first'])
    expect(await authors([token(), plain], 'second')).toEqual(['first', 'second'])
    expect(await authors([token('other'), plain])).toEqual([null, 'second'])
  })

  it('变量名不合格、重复时不存，写明原因', async () => {
    const { c, cookie } = await start()
    const api = client(c, cookie)
    const key = 'providers.claude.environment'
    expect((await api.setting(key, [{ name: '1BAD', sensitive: false, value: 'x' }])).body).toEqual({
      ok: false,
      error: '变量名只能包含字母、数字和下划线，且不能以数字开头',
    })
    expect(
      (
        await api.setting(key, [
          { name: 'A', sensitive: false, value: 'x' },
          { name: 'A', sensitive: false, value: 'y' },
        ])
      ).body,
    ).toEqual({ ok: false, error: '变量名重复：A' })
  })
})

describe('会话配置', () => {
  it('去掉外层会话的变量，盖上环境变量列表，配置目录最后盖；可执行文件按合并后的 PATH 找', () => {
    const { dir, settings, configs } = local({
      PATH: '/usr/bin',
      CLAUDECODE: '1',
      DFS_CONSOLE_ROOT: '/x',
      HOME: '/home/u',
    })
    const bin = join(dir, 'bin')
    writeText(join(bin, 'claude'), '#!/bin/sh\necho 1.0.0\n')
    chmodSync(join(bin, 'claude'), 0o755)
    const home = join(dir, 'claude-home')
    mkdirSync(home)
    settings.set('providers.claude.environment', [
      { name: 'PATH', sensitive: false, value: bin },
      { name: 'CLAUDE_CONFIG_DIR', sensitive: false, value: '/elsewhere' },
    ])
    settings.set('providers.claude.homePath', '~/claude-home')
    expect(configs.toolState('claude')).toBe('custom')
    settings.set('providers.codex.binaryPath', '~/other/codex')
    expect(configs.toolState('codex')).toBe('custom')
    const config = configs.session('claude')
    expect(config.executable).toBe(join(bin, 'claude'))
    expect(config.configDir).toBe(home)
    expect(config.env).toMatchObject({ PATH: bin, HOME: '/home/u', CLAUDE_CONFIG_DIR: home })
    expect(config.env).not.toHaveProperty('CLAUDECODE')
    expect(config.env).not.toHaveProperty('DFS_CONSOLE_ROOT')
  })

  it('指纹：会话配置的任何一项、敏感值、更新过，都会让它变；别的设置不会', () => {
    const { settings, configs } = local({ PATH: '/usr/bin' })
    const first = configs.session('codex').fingerprint
    settings.set('providers.codex.accentColor', '#2563EB')
    settings.set('providers.codex.hiddenModels', ['a'])
    expect(configs.session('codex').fingerprint).toBe(first)
    settings.set('providers.codex.environment', [{ name: 'KEY', sensitive: true, value: 'one' }])
    const withKey = configs.session('codex').fingerprint
    expect(withKey).not.toBe(first)
    settings.set('providers.codex.environment', [{ name: 'KEY', sensitive: true, value: 'two' }])
    expect(configs.session('codex').fingerprint).not.toBe(withKey)
    const beforeArgs = configs.session('codex').fingerprint
    settings.set('providers.codex.launchArgs', '-c "model_reasoning_summary=detailed"')
    expect(configs.session('codex').launchArgs).toEqual(['-c', 'model_reasoning_summary=detailed'])
    expect(configs.session('codex').fingerprint).not.toBe(beforeArgs)
    const beforeBump = configs.session('codex').fingerprint
    configs.bump('codex')
    expect(configs.session('codex').fingerprint).not.toBe(beforeBump)
    expect(configs.session('claude').fingerprint).toBe(configs.session('claude').fingerprint)
  })

  it('推理强度不是设置：DFS_CONSOLE_CODEX_EFFORT 只给 Codex 没有上次选择时的初始档', () => {
    expect(local().configs.initialEffort('codex')).toBeNull()
    const { settings, configs } = local({ DFS_CONSOLE_CODEX_EFFORT: ' low ' })
    expect(configs.initialEffort('codex')).toBe('low')
    expect(configs.initialEffort('claude')).toBeNull()
    expect(local({ DFS_CONSOLE_CODEX_EFFORT: 'model' }).configs.initialEffort('codex')).toBeNull()
    expect(() => settings.info('providers.codex.effort')).toThrow()
  })

  it('启动参数按 shell 的规则拆词', () => {
    expect(tokenizeCliArgs(`--a "b c" 'd e' f\\ g --h=""`)).toEqual(['--a', 'b c', 'd e', 'f g', '--h='])
  })
})

describe('设置项的检查', () => {
  it('可执行文件：命令名或绝对路径', () => {
    expect(checkCommand('claude', '/home/me')).toEqual({ ok: true, value: 'claude' })
    expect(checkCommand('~/bin/claude', '/home/me')).toEqual({ ok: true, value: '/home/me/bin/claude' })
    expect(checkCommand('bin/claude', '/home/me')).toEqual({ ok: false, error: '需填写绝对路径（以 / 或 ~ 开头）' })
    expect(checkCommand('claude; rm', '/home/me').ok).toBe(false)
  })

  it('Windows：可执行文件写 C:\\…\\claude.exe、C:/…、~\\… 都认，命令名照旧', () => {
    const home = 'C:\\Users\\张三'
    expect(checkCommand('C:\\Users\\张三\\AppData\\Roaming\\npm\\claude.cmd', home, 'win32')).toEqual({
      ok: true,
      value: 'C:\\Users\\张三\\AppData\\Roaming\\npm\\claude.cmd',
    })
    expect(checkCommand('c:/Program Files/Claude/claude.exe', home, 'win32')).toEqual({
      ok: true,
      value: 'C:\\Program Files\\Claude\\claude.exe',
    })
    expect(checkCommand('~\\.local\\bin\\claude.exe', home, 'win32')).toEqual({
      ok: true,
      value: 'C:\\Users\\张三\\.local\\bin\\claude.exe',
    })
    expect(checkCommand('\\\\nas\\tools\\codex.exe', home, 'win32')).toEqual({
      ok: true,
      value: '\\\\nas\\tools\\codex.exe',
    })
    expect(checkCommand('claude.exe', home, 'win32')).toEqual({ ok: true, value: 'claude.exe' })
    expect(checkCommand('bin\\claude.exe', home, 'win32')).toMatchObject({
      ok: false,
      error: expect.stringContaining('D:\\'),
    })
  })

  it('配置目录：空着是默认，要已经存在', () => {
    const dir = scratch()
    expect(checkConfigDir('', dir)).toEqual({ ok: true, value: '' })
    expect(checkConfigDir('~/missing', dir)).toEqual({ ok: false, error: '目录不存在：~/missing' })
    mkdirSync(join(dir, 'codex-home'))
    expect(checkConfigDir('~/codex-home', dir)).toEqual({ ok: true, value: join(dir, 'codex-home') })
  })

  it('自动压缩上限：空着或 100000 到 1000000 的整数', () => {
    expect(checkAutoCompactWindow('')).toEqual({ ok: true, value: '' })
    expect(checkAutoCompactWindow('300,000')).toEqual({ ok: true, value: '300000' })
    expect(checkAutoCompactWindow('99999').ok).toBe(false)
    expect(checkAutoCompactWindow('2000000').ok).toBe(false)
  })

  it('强调色、模型列表：规整后再存', () => {
    const { settings } = local()
    expect(settings.set('providers.claude.accentColor', '#2563EB').value).toBe('#2563eb')
    expect(() => settings.set('providers.claude.accentColor', 'blue')).toThrow('#')
    expect(settings.set('providers.claude.hiddenModels', ['a', ' a ', 'b']).value).toEqual(['a', 'b'])
    expect(settings.set('providers.claude.customModels', [{ id: 'claude-x', name: '' }]).value).toEqual([
      { id: 'claude-x', name: 'claude-x' },
    ])
    expect(settings.info('providers.claude.customModels').input).toEqual({ type: 'json' })
  })
})

describe('provider 的接口', () => {
  it('停用后状态写已停用、不检查；打开后照常', async () => {
    const { c, cookie } = await start()
    const api = client(c, cookie)
    await api.setting('providers.claude.enabled', false)
    const disabled = JSON.parse(await api.text('/api/providers')) as ProvidersResponse
    expect(disabled.providers[0]).toMatchObject({
      id: 'claude',
      enabled: false,
      problem: expect.stringContaining('已停用'),
    })
    await api.setting('providers.claude.enabled', true)
    const enabled = JSON.parse(await api.text('/api/providers')) as ProvidersResponse
    expect(enabled.providers[0]).toMatchObject({ id: 'claude', enabled: true, loggedIn: true })
  })

  it('改模型：几处同时改都留着，删自定义模型一次存完、只推一次', async () => {
    const { c, cookie } = await start()
    const api = client(c, cookie)
    const edit = async (body: unknown) => JSON.parse((await api.post('/api/providers/codex/models', body)).text)
    await Promise.all(['a', 'b', 'c'].map((id) => edit({ type: 'add', id, name: id })))
    await Promise.all(['a', 'b', 'c'].map((id) => edit({ type: 'favorite', ids: [id], on: true })))
    const value = (name: string) => c.settings.get(`providers.codex.${name}`)
    expect((value('customModels') as unknown[]).length).toBe(3)
    expect([...(value('favoriteModels') as string[])].sort()).toEqual(['a', 'b', 'c'])
    await edit({ type: 'move', id: 'b', beside: 'a', after: false, shown: ['a', 'b', 'c'] })
    const events = await openEventClient<ConsoleEvent>(`${c.origin}/api/events`, { cookie })
    cleanups.push(events.close)
    expect(await edit({ type: 'remove', id: 'b' })).toMatchObject({ ok: true })
    expect(value('customModels')).toEqual([
      { id: 'a', name: 'a' },
      { id: 'c', name: 'c' },
    ])
    expect(value('modelOrder')).toEqual(['a', 'c'])
    await until(() => events.messages.some((event) => event.type === 'settings'))
    const pushed = events.messages.filter((event) => event.type === 'settings')
    expect(pushed.map((event) => event.settings.length)).toEqual([3])
    expect(await edit({ type: 'rename', id: 'b', name: 'B' })).toEqual({ ok: false, error: '此自定义模型已在别处删除' })
    expect(await edit({ type: 'add', id: 'x'.repeat(201), name: '' })).toMatchObject({ ok: false })
    expect((await api.post('/api/providers/codex/models', { type: 'favorite' })).status).toBe(400)
  })

  it('设置分区里有 provider 的所有设置，JSON 的输入是 json', async () => {
    const { c, cookie } = await start()
    const snapshot = JSON.parse(await client(c, cookie).text('/api/settings')) as SettingsSnapshot
    expect(snapshot.sections.map((section) => section.id)).toContain('providers')
    const environment = snapshot.settings.find((setting) => setting.key === 'providers.codex.environment')
    expect(environment).toMatchObject({ input: { type: 'json' }, value: [], source: 'default' })
  })
})

describe('Claude 的登录方式', () => {
  const OUTER = {
    PATH: '/usr/bin',
    ANTHROPIC_AUTH_TOKEN: 'outer-token',
    CLAUDE_CODE_OAUTH_TOKEN: 'outer-oauth',
    CLAUDE_CODE_USE_VERTEX: '1',
  }

  it('默认：自用版用终端里的登录，环境不动；发布版是 API key、没填', () => {
    const { configs, settings } = local(OUTER)
    const config = configs.claude()
    const options = (settings.info(CLAUDE_AUTH_MODE_KEY).input as { options: { value: string }[] }).options
    if (CLAUDE_SUBSCRIPTION) {
      expect(config.auth).toEqual({ mode: 'login', missing: [] })
      expect(config.env).toMatchObject(OUTER)
      expect(options.map((option) => option.value)).toEqual(['login', 'apiKey', 'bedrock', 'vertex', 'foundry'])
    } else {
      expect(config.auth).toEqual({ mode: 'apiKey', missing: ['API key'] })
      expect(options.map((option) => option.value)).toEqual(['apiKey', 'bedrock', 'vertex', 'foundry'])
      expect(() => settings.set(CLAUDE_AUTH_MODE_KEY, 'login')).toThrow()
    }
  })

  it('API key：存进 secrets/，不进库；只给 claude 这一个 key，盖掉外面的令牌和云厂商开关；指纹跟着变', () => {
    const { configs, settings, secrets, db } = local(OUTER)
    const before = configs.claude().fingerprint
    settings.set(CLAUDE_AUTH_MODE_KEY, 'apiKey')
    expect(configs.claude().auth.missing).toEqual(['API key'])
    settings.set(CLAUDE_CREDENTIALS_KEY, [{ name: 'ANTHROPIC_API_KEY', sensitive: true, value: SECRET }])
    expect(secrets.get(credentialSecretName('ANTHROPIC_API_KEY'))).toBe(SECRET)
    expect(JSON.stringify(db.prepare('SELECT value FROM settings').all())).not.toContain(SECRET)
    expect(settings.get(CLAUDE_CREDENTIALS_KEY)).toEqual([{ name: 'ANTHROPIC_API_KEY', sensitive: true }])
    const config = configs.claude()
    expect(config.auth).toEqual({ mode: 'apiKey', missing: [] })
    expect(config.env.ANTHROPIC_API_KEY).toBe(SECRET)
    for (const name of ['ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_USE_VERTEX']) {
      expect(config.env[name]).toBeUndefined()
    }
    expect(config.fingerprint).not.toBe(before)
    settings.set(CLAUDE_CREDENTIALS_KEY, [{ name: 'ANTHROPIC_API_KEY', sensitive: true }])
    expect(configs.claude().env.ANTHROPIC_API_KEY).toBe(SECRET)
    settings.set(CLAUDE_CREDENTIALS_KEY, [])
    expect(secrets.get(credentialSecretName('ANTHROPIC_API_KEY'))).toBeNull()
    expect(configs.claude().auth.missing).toEqual(['API key'])
  })

  it('没存过的 API key 不带值：整次不存；不认识的名字不收', () => {
    const { settings } = local()
    expect(() => settings.set(CLAUDE_CREDENTIALS_KEY, [{ name: 'ANTHROPIC_API_KEY', sensitive: true }])).toThrow(
      'API key 需填写值',
    )
    expect(() => settings.set(CLAUDE_CREDENTIALS_KEY, [{ name: 'PATH', sensitive: false, value: '/x' }])).toThrow()
  })

  it('云厂商：打开对应的开关、带上填的配置，别的模式的值不给', () => {
    const { configs, settings } = local(OUTER)
    settings.set(CLAUDE_CREDENTIALS_KEY, [
      { name: 'ANTHROPIC_API_KEY', sensitive: true, value: SECRET },
      { name: 'AWS_REGION', sensitive: false, value: 'us-west-2' },
      { name: 'AWS_PROFILE', sensitive: false, value: '' },
    ])
    settings.set(CLAUDE_AUTH_MODE_KEY, 'bedrock')
    const config = configs.claude()
    expect(config.auth).toEqual({ mode: 'bedrock', missing: [] })
    expect(config.env).toMatchObject({ CLAUDE_CODE_USE_BEDROCK: '1', AWS_REGION: 'us-west-2' })
    expect(config.env.ANTHROPIC_API_KEY).toBeUndefined()
    expect(config.env.CLAUDE_CODE_USE_VERTEX).toBeUndefined()
    expect(config.env.AWS_PROFILE).toBeUndefined()
    settings.set(CLAUDE_AUTH_MODE_KEY, 'vertex')
    expect(configs.claude().auth.missing).toEqual(['区域', '项目 ID'])
  })

  it('改了登录方式或配置：通知 Claude 重开会话、重新检查', () => {
    const { settings } = local()
    const changed: string[] = []
    wireProviderSettings({ settings, changed: (provider) => changed.push(provider) })
    settings.set(CLAUDE_AUTH_MODE_KEY, 'bedrock')
    settings.set(CLAUDE_CREDENTIALS_KEY, [{ name: 'AWS_REGION', sensitive: false, value: 'us-east-1' }])
    expect(changed).toEqual(['claude', 'claude'])
  })

  it('换了敏感值也通知重新检查，原样再存不通知', () => {
    const { settings } = local()
    const key = (value?: string) => [{ name: 'ANTHROPIC_API_KEY', sensitive: true, ...(value ? { value } : {}) }]
    settings.set(CLAUDE_CREDENTIALS_KEY, key(SECRET))
    const changed: string[] = []
    wireProviderSettings({ settings, changed: (provider) => changed.push(provider) })
    settings.set(CLAUDE_CREDENTIALS_KEY, key('second'))
    settings.set(CLAUDE_CREDENTIALS_KEY, key())
    expect(changed).toEqual(['claude'])
  })

  it('两个页面各填一项：后存的带着旧修订号就不存，先存的密钥还在', async () => {
    const { c, cookie } = await start()
    const api = client(c, cookie)
    const token = { name: 'AWS_BEARER_TOKEN_BEDROCK', sensitive: true, value: SECRET }
    const region = { name: 'AWS_REGION', sensitive: false, value: 'fake-region' }
    expect((await api.setting(CLAUDE_CREDENTIALS_KEY, [token], [])).body.ok).toBe(true)
    const stale = await api.setting(CLAUDE_CREDENTIALS_KEY, [region], [])
    expect(stale.body).toMatchObject({ ok: false, setting: { value: [{ name: token.name, sensitive: true }] } })
    expect(stale.text).not.toContain(SECRET)
    expect(c.secrets.get(credentialSecretName(token.name))).toBe(SECRET)
  })
})

it.each(['关闭', '重开', '旧检查失败'])('刷新晚返回不覆盖新的启用状态 %s', async (scenario) => {
  const provider = new FakeProvider()
  const events: ConsoleEvent[] = []
  let enabled = true
  const registry = new ProviderRegistry({
    providers: [provider],
    enabled: () => enabled,
    publish: (event) => events.push(event),
  })
  const original = await provider.status()
  let settle!: () => void
  const pending = new Promise<typeof original>((resolve, reject) => {
    settle = () => (scenario === '旧检查失败' ? reject(new Error('failed')) : resolve(original))
  })
  provider.status = () => pending
  const check = registry.guard(provider.id)
  const old = registry.refresh({ refresh: true })
  enabled = false
  registry.changed(provider.id)
  expect(await registry.list()).toMatchObject([{ enabled: false }])
  if (scenario !== '关闭') {
    enabled = true
    provider.status = async () => ({ ...original, executable: null, version: '2' })
    registry.changed(provider.id)
    await registry.refresh()
  }
  settle()
  expect(check).toThrow()
  expect(await old).toMatchObject([enabled ? { enabled: true, version: '2' } : { enabled: false }])
  expect(events.at(-1)).toMatchObject({ type: 'providers', providers: [{ enabled }] })
})

it('只允许明确添加和恢复，移除不改变模型和敏感设置', async () => {
  const { c, cookie } = await start()
  const api = client(c, cookie)
  const path = '/api/providers/codex'
  const key = 'providers.codex.enabled'
  const add = (restore: boolean, enabled = true) => api.post(`${path}/add`, { restore, enabled })
  expect(c.settings.info(key)).toMatchObject({ source: 'default', value: null })
  expect(c.providerConfigs.enabled('codex')).toBe(false)
  expect((await api.setting(key, true)).status).toBe(409)
  expect((await add(false, false)).status).toBe(409)
  expect((await add(false)).status).toBe(200)
  expect((await add(false)).status).toBe(409)
  expect(c.providerConfigs.enabled('codex')).toBe(true)
  await api.setting('providers.codex.favoriteModels', ['a'])
  await api.setting('providers.codex.environment', [{ name: 'KEEP', sensitive: true, value: SECRET }])
  const original = c.settings.get('providers.codex.environment')
  expect((await api.setting(key, false)).status).toBe(200)
  expect((await api.post(`${path}/remove`)).status).toBe(200)
  expect(c.settings.info(key)).toMatchObject({ source: 'stored', value: null })
  expect((await api.post(`/api/settings/${key}/reset`)).status).toBe(409)
  expect((await api.setting(key, true)).status).toBe(409)
  expect((await api.post(`${path}/remove`)).status).toBe(409)
  expect((await add(false)).status).toBe(409)
  expect((await add(true, false)).status).toBe(200)
  expect(c.providerConfigs.enabled('codex')).toBe(false)
  expect((await api.setting(key, true)).status).toBe(200)
  expect((await api.post(`${path}/remove`)).status).toBe(200)
  expect(c.providerConfigs.enabled('codex')).toBe(false)
  expect((await add(true)).status).toBe(200)
  expect(c.providerConfigs.enabled('codex')).toBe(true)
  expect(c.settings.get('providers.codex.favoriteModels')).toEqual(['a'])
  expect(c.settings.get('providers.codex.environment')).toEqual(original)
  expect(c.secrets.get(secretName('codex', 'KEEP'))).toBe(SECRET)
  expect(storedRows(c)).not.toContain(SECRET)
})

it('移除不删除历史、不换助手或偏好，恢复后只能手动在原会话继续', async () => {
  const { c, cookie } = await start()
  const api = client(c, cookie)
  makeVideoRepo(c.root, 'example')
  const project = addProject(c, 'example')
  const original = { provider: 'claude', model: 'haiku', permissionMode: 'supervised' } as const
  c.conversations.rememberDefaults(original)
  const thread = await c.conversations.create(project, { ...original, text: 'before' })
  const provider = c.conversations.providers[0] as FakeProvider
  const session = provider.sessions[0]
  c.conversations.queue(thread.id, 'queued', { threadId: 'sender', title: 'sender' })
  expect((await api.post('/api/providers/claude/remove')).status).toBe(200)
  expect(c.conversations.queuedCount()).toBe(0)
  session.ctx.sink.turnEnded({ status: 'completed' })
  expect(c.conversations.get(thread.id)).toMatchObject(original)
  expect(c.conversations.defaults()).toMatchObject({ provider: 'claude', models: { claude: 'haiku' } })
  await expect(c.conversations.send(thread.id, 'later')).rejects.toMatchObject({ status: 409 })
  await expect(c.conversations.updateSettings(thread.id, { model: 'other' })).rejects.toMatchObject({ status: 409 })
  expect(c.conversations.get(thread.id)).toMatchObject(original)
  expect((await c.registry.update('claude')).ok).toBe(false)
  expect((await api.post('/api/providers/claude/add', { restore: true, enabled: true })).status).toBe(200)
  expect(session.turns).toHaveLength(1)
  await c.conversations.send(thread.id, 'manual')
  expect(session.turns.map((turn) => turn.text)).toEqual(['before', 'manual'])
})
