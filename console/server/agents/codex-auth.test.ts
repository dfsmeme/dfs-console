import { generateKeyPairSync, sign } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { codexApiKeyRejected, codexErrorLink, codexTurnExpired } from '../../shared/codex-auth.ts'
import { SecretStore } from '../secrets.ts'
import { tempDir, until } from '../testing.ts'
import {
  CODEX_API_KEY_PROVIDER,
  CODEX_CHATGPT_PROVIDER,
  CodexProvider,
  codexErrorKind,
  codexProviderArgs,
  codexStateArgs,
} from './codex.ts'
import {
  CODEX_LOGIN_LOST,
  CODEX_PLAN_SCOPE,
  CODEX_RENEW_MARGIN_MS,
  CODEX_SCOPE,
  CodexAuth,
  CodexAuthError,
} from './codex-auth.ts'
import { prepareCodexHome } from './codex-home.ts'
import { type CodexProcess, JsonLineRpc, type RpcHandlers } from './codex-rpc.ts'
import { CodexTestLogin } from './codex-test-login.ts'
import { ProviderRegistry } from './registry.ts'
import { buildSessionConfig } from './session-config.ts'
import type { AgentSink, TurnOutcome } from './types.ts'

type Fields = Record<string, unknown>

const ISSUER = 'https://auth.example.test'
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const JWK = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }

function idToken(claims: Fields) {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' })).toString('base64url')
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
  const signature = sign('sha256', Buffer.from(`${header}.${payload}`), privateKey).toString('base64url')
  return `${header}.${payload}.${signature}`
}

interface OAuthCall {
  url: string
  body: URLSearchParams | null
}

function fakeOpenAI(options: { subject?: string; scope?: string } = {}) {
  const calls: OAuthCall[] = []
  const state = {
    subject: options.subject ?? 'user-sub-1',
    scope: options.scope ?? CODEX_SCOPE,
    refresh: 'ok' as 'ok' | 'invalid_grant' | 'down',
    revoke: 200,
    issued: 0,
    nonce: '',
  }
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const body = typeof init?.body === 'string' ? new URLSearchParams(init.body) : null
    calls.push({ url, body })
    if (url.endsWith('/.well-known/openid-configuration')) {
      return json({ issuer: ISSUER, jwks_uri: `${ISSUER}/jwks`, revocation_endpoint: `${ISSUER}/revoke` })
    }
    if (url === `${ISSUER}/jwks`) return json({ keys: [JWK] })
    if (url === `${ISSUER}/revoke`) return new Response('', { status: state.revoke })
    if (url === `${ISSUER}/token`) {
      const grant = body?.get('grant_type')
      if (grant === 'refresh_token') {
        if (state.refresh === 'invalid_grant') return json({ error: 'invalid_grant' }, 400)
        if (state.refresh === 'down') return json({ error: 'server_error' }, 503)
      }
      state.issued++
      const clientId = body?.get('client_id') ?? ''
      return json({
        access_token: `access-${state.issued}`,
        refresh_token: `refresh-${state.issued}`,
        ...(grant === 'authorization_code'
          ? {
              id_token: idToken({
                iss: ISSUER,
                aud: clientId,
                sub: state.subject,
                email: 'friend@example.com',
                nonce: state.nonce,
                exp: Math.floor(Date.now() / 1000) + 3600,
                'https://api.openai.com/auth': { chatgpt_plan_type: 'plus' },
              }),
            }
          : {}),
        token_type: 'Bearer',
        expires_in: 3600,
        scope: state.scope,
      })
    }
    return new Response('not found', { status: 404 })
  }) as typeof fetch
  return { calls, state, fetch: fakeFetch }
}

let temp: ReturnType<typeof tempDir>
let secrets: SecretStore
let now: number

beforeEach(() => {
  temp = tempDir('dfs-console-codex-auth-')
  secrets = new SecretStore(join(temp.dir, 'secrets'))
  now = Date.now()
})

afterEach(() => temp.remove())

function makeAuth(openai = fakeOpenAI(), flowTimeoutMs?: number, store = secrets) {
  const changes: ('signedIn' | undefined)[] = []
  const auth = new CodexAuth({
    secrets: store,
    fetch: openai.fetch,
    now: () => now,
    discoveryUrl: `${ISSUER}/.well-known/openid-configuration`,
    authorizeUrl: `${ISSUER}/authorize`,
    tokenUrl: `${ISSUER}/token`,
    issuer: ISSUER,
    onChange: (event) => changes.push(event),
    flowTimeoutMs,
  })
  return { auth, openai, changes }
}

async function signIn(auth: CodexAuth, openai: ReturnType<typeof fakeOpenAI>, options: { clientId?: string } = {}) {
  const { flowId } = await auth.start(options)
  const url = new URL(auth.authorizationUrl(flowId) ?? '')
  openai.state.nonce = url.searchParams.get('nonce') ?? ''
  const callback = new URL(url.searchParams.get('redirect_uri') ?? '')
  callback.searchParams.set('code', 'the-code')
  callback.searchParams.set('state', url.searchParams.get('state') ?? '')
  callback.searchParams.set('scope', openai.state.scope)
  if (!options.clientId) callback.searchParams.set('client_id', 'oaiapp_friend')
  const response = await fetch(callback)
  return { url, response, page: await response.text() }
}

describe('用 ChatGPT 登录', () => {
  it('第一次登录走动态注册：授权地址照官方的参数，名字和 app-server 的 clientInfo.name 一致', async () => {
    const { auth } = makeAuth()
    const { flowId } = await auth.start()
    const url = new URL(auth.authorizationUrl(flowId) ?? '')
    expect(url.origin + url.pathname).toBe(`${ISSUER}/authorize`)
    const params = Object.fromEntries(url.searchParams)
    expect(params).toMatchObject({
      client_id: 'dynamic_agent_client',
      agent_name_hint: 'dfs-console',
      response_type: 'code',
      scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',
      resource: 'https://api.openai.com/v1',
      code_challenge_method: 'S256',
    })
    expect(params.ext_agent_host_id).toMatch(/^urn:uuid:[0-9a-f-]{36}$/)
    expect(params.redirect_uri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/)
    expect(params.code_challenge).toMatch(/^[\w-]{43}$/)
    expect(auth.state().pending?.flowId).toBe(flowId)
    auth.cancel()
    expect(auth.authorizationUrl(flowId)).toBeNull()
  })

  it('回调换令牌、核对身份后存在本机（0600），页面和状态里没有令牌', async () => {
    const { auth, openai } = makeAuth()
    const { page, response } = await signIn(auth, openai)
    expect(response.status).toBe(200)
    expect(page).toContain('登录完成')
    const exchange = openai.calls.find((call) => call.body?.get('grant_type') === 'authorization_code')
    expect(Object.fromEntries(exchange?.body ?? [])).toMatchObject({
      client_id: 'oaiapp_friend',
      code: 'the-code',
      resource: 'https://api.openai.com/v1',
    })
    expect(exchange?.body?.get('code_verifier')).toMatch(/^[\w-]{43,128}$/)
    const state = auth.state()
    expect(state).toMatchObject({
      method: 'chatgpt',
      pending: null,
      error: null,
      accounts: [
        {
          clientId: 'oaiapp_friend',
          email: 'friend@example.com',
          plan: 'plus',
          signedIn: true,
          active: true,
          planUsage: true,
        },
      ],
    })
    expect(JSON.stringify(state)).not.toContain('access-')
    expect(auth.summary()).toEqual({ usable: true, email: 'friend@example.com', plan: 'plus', problem: null })
    expect(statSync(join(temp.dir, 'secrets', 'codex.chatgpt')).mode & 0o777).toBe(0o600)
    expect(statSync(join(temp.dir, 'secrets')).mode & 0o777).toBe(0o700)
    expect(await auth.credential()).toEqual({ method: 'chatgpt', token: 'access-1', clientId: 'oaiapp_friend' })
  })

  it('再次登录用存下的 client_id 和 id_token_hint，不带 agent_name_hint；换成别的账号就不改存的登录', async () => {
    const { auth, openai } = makeAuth()
    await signIn(auth, openai)
    const hostId = new URL(auth.authorizationUrl((await auth.start()).flowId) ?? '').searchParams.get(
      'ext_agent_host_id',
    )
    auth.cancel()
    openai.state.subject = 'someone-else'
    const { url, page } = await signIn(auth, openai, { clientId: 'oaiapp_friend' })
    expect(url.searchParams.get('client_id')).toBe('oaiapp_friend')
    expect(url.searchParams.has('agent_name_hint')).toBe(false)
    expect(url.searchParams.get('id_token_hint')).toBeTruthy()
    expect(url.searchParams.get('login_hint')).toBe('friend@example.com')
    expect(url.searchParams.get('ext_agent_host_id')).toBe(hostId)
    expect(page).toContain('另一个 ChatGPT 账号')
    expect((await auth.credential()).token).toBe('access-1')
  })

  it('没允许用 ChatGPT 套餐：留下登录、不能用，提示再授权一次', async () => {
    const { auth, openai } = makeAuth(fakeOpenAI({ scope: 'openid profile email offline_access' }))
    const { page } = await signIn(auth, openai)
    expect(page).toContain('未授权 Codex 使用 ChatGPT 套餐')
    expect(auth.state().accounts[0]).toMatchObject({ signedIn: true, planUsage: false })
    await expect(auth.credential()).rejects.toBeInstanceOf(CodexAuthError)
    const again = new URL(auth.authorizationUrl((await auth.start({ clientId: 'oaiapp_friend' })).flowId) ?? '')
    expect(again.searchParams.get('prompt')).toBe('consent')
    auth.cancel()
  })

  it('拒绝授权：不换令牌，写明原因', async () => {
    const { auth, openai } = makeAuth()
    const { flowId } = await auth.start()
    const url = new URL(auth.authorizationUrl(flowId) ?? '')
    const callback = new URL(url.searchParams.get('redirect_uri') ?? '')
    callback.searchParams.set('error', 'access_denied')
    callback.searchParams.set('state', url.searchParams.get('state') ?? '')
    await fetch(callback)
    expect(openai.calls.some((call) => call.url.endsWith('/token'))).toBe(false)
    expect(auth.state().error).toContain('取消授权')
  })

  it('不认 state 不对的回调，正在进行的登录不受影响', async () => {
    const { auth } = makeAuth()
    const { flowId } = await auth.start()
    const url = new URL(auth.authorizationUrl(flowId) ?? '')
    const callback = new URL(url.searchParams.get('redirect_uri') ?? '')
    callback.searchParams.set('code', 'x')
    callback.searchParams.set('state', 'wrong')
    expect((await fetch(callback)).status).toBe(400)
    expect(auth.state().pending?.flowId).toBe(flowId)
    auth.cancel()
  })
})

async function callbackFor(auth: CodexAuth, openai: ReturnType<typeof fakeOpenAI>) {
  const { flowId } = await auth.start()
  const url = new URL(auth.authorizationUrl(flowId) ?? '')
  openai.state.nonce = url.searchParams.get('nonce') ?? ''
  const callback = new URL(url.searchParams.get('redirect_uri') ?? '')
  callback.searchParams.set('code', 'pasted-code')
  callback.searchParams.set('scope', openai.state.scope)
  callback.searchParams.set('state', url.searchParams.get('state') ?? '')
  callback.searchParams.set('client_id', 'oaiapp_friend')
  return { flowId, callback }
}

const exchanged = (openai: ReturnType<typeof fakeOpenAI>) =>
  openai.calls.filter((call) => call.body?.get('grant_type') === 'authorization_code').length

describe('从别的设备粘回回调地址（0196）', () => {
  it('粘回这次登录的地址就完成登录；再粘一次、本机回调再到都写这次登录已完成', async () => {
    const { auth, openai } = makeAuth()
    const { callback } = await callbackFor(auth, openai)
    await auth.paste(`  ${callback.href}\n`)
    expect(auth.state()).toMatchObject({
      pending: null,
      error: null,
      accounts: [{ email: 'friend@example.com', plan: 'plus', signedIn: true }],
    })
    expect(exchanged(openai)).toBe(1)
    await expect(auth.paste(callback.href)).rejects.toThrow('这次登录已完成')
    expect(exchanged(openai)).toBe(1)
  })

  it('不带 http:// 的也认', async () => {
    const { auth, openai } = makeAuth()
    const { callback } = await callbackFor(auth, openai)
    await auth.paste(callback.href.replace('http://', ''))
    expect(auth.state().accounts[0]?.signedIn).toBe(true)
  })

  it('本机浏览器先回调：粘回的写这次登录已完成，不再换令牌', async () => {
    const { auth, openai } = makeAuth()
    const { callback } = await callbackFor(auth, openai)
    const page = await (await fetch(callback)).text()
    expect(page).toContain('登录完成')
    await expect(auth.paste(callback.href)).rejects.toThrow('这次登录已完成')
    expect(exchanged(openai)).toBe(1)
  })

  it('同时到的以先到的为准', async () => {
    const { auth, openai } = makeAuth()
    const { callback } = await callbackFor(auth, openai)
    const [pasted, local] = await Promise.allSettled([auth.paste(callback.href), fetch(callback).then((r) => r.text())])
    expect(pasted.status).toBe('fulfilled')
    expect(local.status === 'fulfilled' ? local.value : '').toContain('这次登录已完成')
    expect(exchanged(openai)).toBe(1)
  })

  it('state 不对：写明不属于这次登录，登录还在进行', async () => {
    const { auth, openai } = makeAuth()
    const { flowId, callback } = await callbackFor(auth, openai)
    callback.searchParams.set('state', 'someone-elses')
    await expect(auth.paste(callback.href)).rejects.toThrow('不属于这次登录')
    expect(auth.state().pending?.flowId).toBe(flowId)
    expect(exchanged(openai)).toBe(0)
    auth.cancel()
    await expect(auth.paste(callback.href)).rejects.toThrow('没有正在进行的登录')
  })

  it('不是 127.0.0.1 的回调地址：写明要粘哪一段，不换令牌', async () => {
    const { auth, openai } = makeAuth()
    const { callback } = await callbackFor(auth, openai)
    const other = new URL(callback.href)
    other.port = String(Number(callback.port) === 65535 ? 1 : Number(callback.port) + 1)
    const wrong = [
      callback.href.replace('127.0.0.1', 'example.com'),
      callback.href.replace('http://', 'https://'),
      callback.href.replace('/auth/callback', '/auth/other'),
      other.href,
      'pasted-code',
      '',
    ]
    for (const text of wrong) await expect(auth.paste(text)).rejects.toThrow('不是这次登录的回调地址')
    expect(exchanged(openai)).toBe(0)
    expect(auth.state().pending).not.toBeNull()
    auth.cancel()
  })

  it('过了 10 分钟：写明已过期，不换令牌', async () => {
    const { auth, openai } = makeAuth(fakeOpenAI(), 30)
    const { callback } = await callbackFor(auth, openai)
    await until(() => auth.state().pending === null)
    await expect(auth.paste(callback.href)).rejects.toThrow('已过期')
    expect(exchanged(openai)).toBe(0)
  })

  it('换令牌失败：错误写在状态里，授权码不进错误和状态', async () => {
    const { auth, openai } = makeAuth(fakeOpenAI({ subject: 'x' }))
    const { callback } = await callbackFor(auth, openai)
    openai.state.nonce = 'not-the-nonce'
    await auth.paste(callback.href)
    const state = JSON.stringify(auth.state())
    expect(auth.state().error).toBeTruthy()
    expect(state).not.toContain('pasted-code')
    expect(state).not.toContain(callback.searchParams.get('state') ?? 'x')
    await expect(auth.paste(callback.href)).rejects.toThrow('这次登录已经结束')
    expect(exchanged(openai)).toBe(1)
  })
})

describe('续期、失效、退出', () => {
  it('两份工作台有独立的授权和主机标识，重开副本后单独退出不会动另一份', async () => {
    const other = makeAuth()
    const original = await signIn(other.auth, other.openai)
    const dir = join(temp.dir, 'assistant', 'secrets')
    const isolated = makeAuth(fakeOpenAI(), undefined, new SecretStore(dir))
    const provider = new CodexProvider({ auth: isolated.auth })
    expect(provider.remoteLoginProblem()).toContain('Codex 未登录')
    const login = await signIn(isolated.auth, isolated.openai)
    expect(login.url.searchParams.get('ext_agent_host_id')).not.toBe(original.url.searchParams.get('ext_agent_host_id'))
    expect(isolated.changes).toEqual([undefined, 'signedIn'])
    expect(provider.remoteLoginProblem()).toBeNull()
    isolated.auth.shutdown()
    const reopened = makeAuth(isolated.openai, undefined, new SecretStore(dir))
    expect(reopened.auth.summary().usable).toBe(true)
    const { flowId } = await reopened.auth.start()
    const reopenedUrl = new URL(reopened.auth.authorizationUrl(flowId) ?? '')
    expect(reopenedUrl.searchParams.get('ext_agent_host_id')).toBe(login.url.searchParams.get('ext_agent_host_id'))
    reopened.auth.cancel()
    expect(reopened.changes).not.toContain('signedIn')
    expect(await reopened.auth.logout()).toBeNull()
    expect(provider.remoteLoginProblem()).toContain('Codex 未登录')
    expect(other.auth.summary().usable).toBe(true)
    expect(other.openai.calls.filter(({ url }) => url.endsWith('/revoke'))).toHaveLength(0)
    expect(isolated.openai.calls.filter(({ url }) => url.endsWith('/revoke'))).toHaveLength(1)
    await provider.shutdown()
  })

  it('离到期不到 20 分钟时先续期，换下令牌一起存', async () => {
    const { auth, openai } = makeAuth()
    await signIn(auth, openai)
    now += 60 * 60_000 - CODEX_RENEW_MARGIN_MS + 1000
    const credential = await auth.credential()
    expect(credential.token).toBe('access-2')
    const refresh = openai.calls.find((call) => call.body?.get('grant_type') === 'refresh_token')
    expect(Object.fromEntries(refresh?.body ?? [])).toEqual({
      grant_type: 'refresh_token',
      client_id: 'oaiapp_friend',
      refresh_token: 'refresh-1',
      resource: 'https://api.openai.com/v1',
    })
    expect((await auth.credential()).token).toBe('access-2')
  })

  it('刷新被拒（授权撤销）：清掉令牌、写明登录失效，不再重试', async () => {
    const { auth, openai } = makeAuth()
    await signIn(auth, openai)
    openai.state.refresh = 'invalid_grant'
    now += 59 * 60_000
    await expect(auth.credential()).rejects.toThrow(CODEX_LOGIN_LOST())
    const refreshes = () => openai.calls.filter((call) => call.body?.get('grant_type') === 'refresh_token').length
    expect(refreshes()).toBe(1)
    await expect(auth.credential()).rejects.toThrow(CODEX_LOGIN_LOST())
    expect(refreshes()).toBe(1)
    expect(auth.summary().problem).toContain(CODEX_LOGIN_LOST())
    expect(codexErrorLink(auth.summary().problem ?? '')).toBe('settings')
    expect(auth.state().accounts[0]).toMatchObject({ signedIn: false })
  })

  it('刷新时 OpenAI 暂时不可用：令牌没过期就接着用，过期了写明稍后再试，登录保留', async () => {
    const { auth, openai } = makeAuth()
    await signIn(auth, openai)
    openai.state.refresh = 'down'
    now += 50 * 60_000
    expect((await auth.credential()).token).toBe('access-1')
    now += 20 * 60_000
    await expect(auth.credential()).rejects.toThrow('续期 ChatGPT 登录失败')
    expect(auth.state().accounts[0]?.signedIn).toBe(true)
  })

  it('一轮里被拒：令牌过了期限算这一轮跑太久；没过期算登录被断开', async () => {
    const { auth, openai } = makeAuth()
    await signIn(auth, openai)
    const credential = await auth.credential()
    expect(auth.isCurrent(credential)).toBe(true)
    now += 61 * 60_000
    expect(auth.isCurrent(credential)).toBe(false)
    expect(auth.unauthorized(credential)).toBe('expired')
    expect(auth.state().accounts[0]?.signedIn).toBe(true)
    now -= 61 * 60_000
    expect(auth.unauthorized(credential)).toBe('lost')
    expect(auth.state().accounts[0]?.signedIn).toBe(false)
  })

  it('退出：撤销刷新令牌、删掉本机的令牌，账号的注册留着下次用；撤销没确认就写明去 ChatGPT 设置断开', async () => {
    const { auth, openai } = makeAuth()
    await signIn(auth, openai)
    expect(await auth.logout()).toBeNull()
    const revoke = openai.calls.find((call) => call.url === `${ISSUER}/revoke`)
    expect(Object.fromEntries(revoke?.body ?? [])).toEqual({
      token: 'refresh-1',
      token_type_hint: 'refresh_token',
      client_id: 'oaiapp_friend',
    })
    expect(auth.state().accounts).toMatchObject([{ clientId: 'oaiapp_friend', signedIn: false, active: false }])
    await expect(auth.credential()).rejects.toThrow('Codex 未登录')
    const again = new URL(auth.authorizationUrl((await auth.start({ clientId: 'oaiapp_friend' })).flowId) ?? '')
    expect(again.searchParams.has('id_token_hint')).toBe(false)
    auth.cancel()
    await signIn(auth, openai, { clientId: 'oaiapp_friend' })
    openai.state.revoke = 400
    expect(await auth.remove('oaiapp_friend')).toContain('ChatGPT 设置')
    expect(auth.state().accounts).toEqual([])
  })

  it('API key：按敏感值存，选了它就只用它，不悄悄换回 ChatGPT', async () => {
    const { auth, openai } = makeAuth()
    await signIn(auth, openai)
    auth.setApiKey(' sk-test-123 ')
    expect(auth.state()).toMatchObject({ method: 'apiKey', apiKey: true })
    expect(JSON.stringify(auth.state())).not.toContain('sk-test')
    expect(await auth.credential()).toEqual({ method: 'apiKey', token: 'sk-test-123', clientId: null })
    expect(auth.summary()).toMatchObject({ usable: true, plan: 'API key' })
    auth.setMethod('chatgpt')
    expect((await auth.credential()).method).toBe('chatgpt')
    await auth.logout()
    await expect(auth.credential()).rejects.toThrow('Codex 未登录')
    auth.clearApiKey()
    expect(auth.state().apiKey).toBe(false)
  })
})

describe('工作台自己的 CODEX_HOME', () => {
  it('链接 Codex 目录里的配置和会话记录，不链接登录文件，留下的 auth.json 删掉', () => {
    const shared = join(temp.dir, 'dot-codex')
    mkdirSync(join(shared, 'sessions'), { recursive: true })
    for (const name of ['auth.json', 'auth.json.lock', 'models_cache.json', 'config.toml']) {
      writeFileSync(join(shared, name), 'x')
    }
    const home = join(temp.dir, 'codex-home')
    mkdirSync(home)
    writeFileSync(join(home, 'auth.json'), 'stale')
    prepareCodexHome(home, shared)
    expect(readdirSync(home).sort()).toEqual(['config.toml', 'sessions'])
    expect(lstatSync(join(home, 'sessions')).isSymbolicLink()).toBe(true)
    expect(statSync(home).mode & 0o777).toBe(0o700)
    expect(existsSync(join(home, 'auth.json'))).toBe(false)
    expect(() => prepareCodexHome(home, home)).toThrow()
  })
})

describe('Codex 适配器接上登录', () => {
  function fakeSpawn(respond: (message: Fields) => unknown) {
    const spawned: { env: Record<string, string | undefined>; args: string[]; sent: Fields[] }[] = []
    let notify: (method: string, params: unknown) => void = () => {}
    const spawn = (
      _executable: string,
      env: Record<string, string | undefined>,
      handlers: RpcHandlers,
      args: string[],
    ): CodexProcess => {
      const record = { env, args, sent: [] as Fields[] }
      spawned.push(record)
      const rpc: JsonLineRpc = new JsonLineRpc((line) => {
        const message = JSON.parse(line) as Fields
        record.sent.push(message)
        if (message.method && message.id !== undefined) {
          void Promise.resolve(respond(message)).then((result) =>
            rpc.receive(JSON.stringify({ id: message.id, result })),
          )
        }
      }, handlers)
      notify = (method, params) => rpc.receive(JSON.stringify({ method, params }))
      return { rpc, exited: new Promise(() => {}), kill: () => {} }
    }
    return { spawn, spawned, notify: (method: string, params: unknown) => notify(method, params) }
  }

  function sink() {
    const items = new Map<string, unknown>()
    const outcomes: TurnOutcome[] = []
    const sessions: string[] = []
    const value: AgentSink = {
      item: (id, item) => items.set(id, item),
      approval: async () => ({ decision: 'accept', feedback: null }),
      image: () => null,
      providerSession: (id) => sessions.push(id),
      turnEnded: (outcome) => outcomes.push(outcome),
    }
    return { value, items, outcomes, sessions }
  }

  function setup(respond: (message: Fields) => unknown, command = '/bin/sh') {
    const fake = fakeSpawn(respond)
    const shared = join(temp.dir, 'dot-codex')
    mkdirSync(shared)
    writeFileSync(join(shared, 'auth.json'), '{}')
    const config = buildSessionConfig({
      provider: 'codex',
      command,
      configDir: shared,
      launchArgs: ['--x'],
      variables: [],
      base: { PATH: '/bin', OPENAI_API_KEY: 'ambient', ACCESS_TOKEN: 'ambient' },
      generation: 0,
    })
    const { auth, openai } = makeAuth()
    const provider = new CodexProvider({
      spawn: fake.spawn,
      config: () => config,
      auth,
      codexHome: join(temp.dir, 'codex-home'),
    })
    return { fake, auth, openai, provider }
  }

  const open = (provider: CodexProvider, recorded: ReturnType<typeof sink>, providerSessionId: string | null) =>
    provider.open({
      threadId: 'thr',
      cwd: '/work',
      providerSessionId,
      resume: Boolean(providerSessionId),
      model: 'gpt-6-luna',
      permissionMode: 'supervised',
      mcpServers: [],
      sink: recorded.value,
    })

  it('没登录不开一轮，写明去设置登录', async () => {
    const { provider } = setup(() => ({}))
    const recorded = sink()
    await expect(
      open(provider, recorded, null).startTurn({
        turnId: 't1',
        text: 'hi',
        model: 'gpt-6-luna',
        permissionMode: 'supervised',
      }),
    ).rejects.toThrow('Codex 未登录')
  })

  it('普通登录即使状态目录建不成，也先清理过期的凭据', () => {
    const { provider } = setup(() => ({}))
    const home = join(temp.dir, 'codex-home')
    mkdirSync(home)
    writeFileSync(join(home, 'auth.json'), '{}')
    writeFileSync(join(temp.dir, 'codex-state'), '')
    expect(() => provider.runtime(provider.config(), null)).toThrow()
    expect(existsSync(join(home, 'auth.json'))).toBe(false)
  })

  it('普通登录的账号响应整体为空时，工作台登录摘要不能盖掉探测失败', async () => {
    const { provider, auth, openai } = setup((msg) => {
      if (msg.method === 'account/read') return null
      if (msg.method === 'model/list') return { data: [] }
      return {}
    })
    await signIn(auth, openai)
    const status = await provider.status()
    expect(status.loggedIn).toBe(false)
    expect(status.problem).toContain('检查')
    await provider.shutdown()
  })

  it('两个测试副本共用可写登录目录，状态库各自独立，不接管登录和锁，也不开远程会话', async () => {
    const home = join(temp.dir, '.cache', 'dfs-test', 'codex-home')
    mkdirSync(home, { recursive: true, mode: 0o700 })
    writeFileSync(join(home, 'auth.json'), '{}', { mode: 0o600 })
    writeFileSync(join(home, 'auth.lock'), '')
    const before = statSync(join(home, 'auth.lock')).ino
    const fake = fakeSpawn((message) => {
      if (message.method === 'account/read') return { account: { type: 'chatgpt', email: 'test@example.com' } }
      if (message.method === 'model/list') return { data: [] }
      return {}
    })
    const config = buildSessionConfig({
      provider: 'codex',
      command: '/bin/sh',
      configDir: join(temp.dir, 'other'),
      launchArgs: ['--startup-sign-out'],
      variables: [],
      generation: 0,
      base: {
        ACCESS_TOKEN: 'ambient',
        CODEX_ACCESS_TOKEN: 'ambient',
        OPENAI_API_KEY: 'ambient',
        CODEX_API_KEY: 'ambient',
        CODEX_REFRESH_TOKEN_URL_OVERRIDE: 'ambient',
      },
    })
    const [a, b] = ['a', 'b'].map((name) => {
      const data = join(temp.dir, name)
      mkdirSync(data)
      return new CodexProvider({
        config: () => config,
        spawn: fake.spawn,
        testLogin: new CodexTestLogin(home, data, temp.dir),
        codexHome: join(data, 'codex-home'),
      })
    })
    const [first, second] = await Promise.all([a.status(), b.status()])
    for (const status of [first, second]) {
      expect(status).toMatchObject({ loggedIn: true, problem: null, codexTestLogin: true, account: null })
      expect(status.codexAuth).toBeUndefined()
    }
    writeFileSync(join(home, 'replacement'), '{}', { mode: 0o600 })
    renameSync(join(home, 'replacement'), join(home, 'auth.json'))
    await Promise.all([a.connectForTurn(), b.connectForTurn()])
    const remote = join(temp.dir, 'remote')
    await expect(a.connectRemote({ key: 'remote', home: remote, workDir: join(temp.dir, 'work') })).rejects.toThrow(
      '测试登录模式下不开远程会话',
    )
    expect(existsSync(remote)).toBe(false)
    expect(fake.spawned).toHaveLength(2)
    expect(new Set(fake.spawned.map((s) => s.env.CODEX_SQLITE_HOME))).toEqual(
      new Set([join(temp.dir, 'a', 'codex-state'), join(temp.dir, 'b', 'codex-state')]),
    )
    for (const { env, args } of fake.spawned) {
      expect(env.CODEX_HOME).toBe(home)
      expect(Object.values(env)).not.toContain('ambient')
      expect(args).not.toContain('--startup-sign-out')
      expect(args.join(' ')).not.toContain('model_providers.')
      expect(args).toContain('cli_auth_credentials_store="file"')
    }
    await Promise.all([a.shutdown(), b.shutdown()])
    expect(statSync(join(home, 'auth.lock')).ino).toBe(before)
    expect(readdirSync(home).sort()).toEqual(['auth.json', 'auth.lock'])
    expect(existsSync(secrets.dir)).toBe(false)
    const registry = new ProviderRegistry({ providers: [a], enabled: () => false })
    expect((await registry.list())[0]).toMatchObject({ enabled: false, codexTestLogin: true })
  })

  it('令牌经 ACCESS_TOKEN 交给 app-server，用工作台的 CODEX_HOME 和官方的 provider 配置；旧会话 fork 到新 provider', async () => {
    const { provider, fake, auth, openai } = setup((message) => {
      if (message.method === 'thread/resume') return { thread: { id: 'old', modelProvider: 'openai' } }
      if (message.method === 'thread/fork') return { thread: { id: 'forked' } }
      if (message.method === 'turn/start') return { turn: { id: 'ct1' } }
      return {}
    })
    await signIn(auth, openai)
    const recorded = sink()
    await open(provider, recorded, 'old').startTurn({
      turnId: 't1',
      text: 'hi',
      model: 'gpt-6-luna',
      permissionMode: 'supervised',
    })
    const [first] = fake.spawned
    expect(first?.env.ACCESS_TOKEN).toBe('access-1')
    expect(first?.env.OPENAI_API_KEY).toBeUndefined()
    expect(first?.env.CODEX_HOME).toBe(join(temp.dir, 'codex-home'))
    expect(existsSync(join(temp.dir, 'codex-home', 'auth.json'))).toBe(false)
    const stateDir = join(temp.dir, 'codex-state')
    expect(first?.env.CODEX_SQLITE_HOME).toBe(stateDir)
    expect(first?.args).toEqual(['app-server', ...codexProviderArgs('chatgpt'), ...codexStateArgs(stateDir), '--x'])
    expect(first?.args).toContain(`model_providers.${CODEX_CHATGPT_PROVIDER}.env_key="ACCESS_TOKEN"`)
    expect(first?.args).toContain(`model_provider="${CODEX_CHATGPT_PROVIDER}"`)
    expect(first?.args).toContain(`model_providers.${CODEX_API_KEY_PROVIDER}.env_key="OPENAI_API_KEY"`)
    const fork = first?.sent.find((message) => message.method === 'thread/fork')
    expect(fork?.params).toMatchObject({ threadId: 'old', modelProvider: CODEX_CHATGPT_PROVIDER })
    expect(recorded.sessions).toEqual(['forked'])
    const turn = first?.sent.find((message) => message.method === 'turn/start')
    expect((turn?.params as Fields | undefined)?.threadId).toBe('forked')
  })

  it('两轮之间续期：重启 app-server 再 thread/resume，不在会话里说"设置已更改"', async () => {
    const { provider, fake, auth, openai } = setup((message) => {
      if (message.method === 'thread/start') return { thread: { id: 'th' } }
      if (message.method === 'thread/resume') return { thread: { id: 'th', modelProvider: CODEX_CHATGPT_PROVIDER } }
      if (message.method === 'turn/start') return { turn: { id: `ct${Math.random()}` } }
      return {}
    })
    await signIn(auth, openai)
    const recorded = sink()
    const session = open(provider, recorded, null)
    await session.startTurn({ turnId: 't1', text: 'a', model: 'gpt-6-luna', permissionMode: 'supervised' })
    await until(() => fake.spawned[0]?.sent.find((message) => message.method === 'turn/start'))
    await session.close()
    now += 45 * 60_000
    const next = open(provider, recorded, 'th')
    await next.startTurn({ turnId: 't2', text: 'b', model: 'gpt-6-luna', permissionMode: 'supervised' })
    expect(fake.spawned).toHaveLength(2)
    expect(fake.spawned[1]?.env.ACCESS_TOKEN).toBe('access-2')
    expect(fake.spawned[1]?.sent.some((message) => message.method === 'thread/resume')).toBe(true)
    expect([...recorded.items.keys()].some((key) => key.includes('reopen'))).toBe(false)
  })

  it('一轮里 401：令牌已过期写明这一轮跑得比令牌长，不自动重来；状态里账号仍登着', async () => {
    const { provider, fake, auth, openai } = setup((message) => {
      if (message.method === 'thread/start') return { thread: { id: 'th' } }
      if (message.method === 'turn/start') return { turn: { id: 'ct1' } }
      return {}
    })
    await signIn(auth, openai)
    const recorded = sink()
    await open(provider, recorded, null).startTurn({
      turnId: 't1',
      text: 'a',
      model: 'gpt-6-luna',
      permissionMode: 'supervised',
    })
    now += 61 * 60_000
    const error = {
      message: 'unexpected status 401 Unauthorized',
      codexErrorInfo: { httpConnectionFailed: { httpStatusCode: 401 } },
    }
    fake.notify('error', { threadId: 'th', turnId: 'ct1', willRetry: false, error })
    fake.notify('turn/completed', { threadId: 'th', turn: { id: 'ct1', status: 'failed', error } })
    const outcome = await until(() => recorded.outcomes[0])
    expect(outcome).toMatchObject({ status: 'failed' })
    expect(outcome.status === 'failed' && outcome.error).toContain(codexTurnExpired())
    expect([...recorded.items.keys()].some((key) => key.startsWith('error:'))).toBe(false)
    expect(fake.spawned[0]?.sent.filter((message) => message.method === 'turn/start')).toHaveLength(1)
    expect(auth.state().accounts[0]?.signedIn).toBe(true)
  })

  it('官方 CLI 的模型缓存和 codex 同版本时交给 app-server；缓存更新后下一次检查、下一轮就换，会话里不记重开', async () => {
    const codex = join(temp.dir, 'bin', 'codex')
    mkdirSync(join(temp.dir, 'bin'))
    writeFileSync(codex, '#!/bin/sh\necho "codex-cli 0.177.1"\n', { mode: 0o755 })
    let turns = 0
    const { provider, fake, auth, openai } = setup((message) => {
      if (message.method === 'account/read') return { account: null, requiresOpenaiAuth: false }
      if (message.method === 'model/list') return { data: [{ model: 'gpt-6-luna' }], nextCursor: null }
      if (message.method === 'thread/start') return { thread: { id: 'th' } }
      if (message.method === 'thread/resume') return { thread: { id: 'th', modelProvider: CODEX_CHATGPT_PROVIDER } }
      if (message.method === 'turn/start') return { turn: { id: `ct${++turns}` } }
      return {}
    }, codex)
    const cache = (slugs: string[], client_version = '0.177.1') =>
      writeFileSync(
        join(temp.dir, 'dot-codex', 'models_cache.json'),
        JSON.stringify({ client_version, identity: 'cli', models: slugs.map((slug) => ({ slug })) }),
      )
    const catalogPath = join(temp.dir, 'codex-models', 'codex-models-0.177.1.json')
    const catalogArg = `model_catalog_json=${JSON.stringify(catalogPath)}`
    const models = () => JSON.parse(readFileSync(catalogPath, 'utf8')).models.map((model: Fields) => model.slug)

    cache(['gpt-6-luna'], '0.169.0')
    await provider.status({ refresh: true })
    expect(fake.spawned[0]?.args).not.toContain(catalogArg)

    cache(['gpt-6-luna'])
    await provider.status({ refresh: true })
    expect(fake.spawned).toHaveLength(2)
    expect(fake.spawned[1]?.args).toContain(catalogArg)
    expect(models()).toEqual(['gpt-6-luna'])
    expect(readdirSync(join(temp.dir, 'dot-codex')).sort()).toEqual(['auth.json', 'models_cache.json'])

    await signIn(auth, openai)
    const recorded = sink()
    const session = open(provider, recorded, null)
    await session.startTurn({ turnId: 't1', text: 'a', model: 'gpt-6-luna', permissionMode: 'supervised' })
    const turnApp = fake.spawned.length - 1
    expect(fake.spawned[turnApp]?.args).toContain(catalogArg)
    fake.notify('turn/completed', { threadId: 'th', turn: { id: 'ct1', status: 'completed' } })
    await until(() => recorded.outcomes[0])

    cache(['gpt-6.3-astra', 'gpt-6-luna'])
    await provider.status({ refresh: true })
    expect(models()).toEqual(['gpt-6.3-astra', 'gpt-6-luna'])
    expect(fake.spawned.at(-1)?.args).toContain(catalogArg)
    const before = fake.spawned.length
    await session.startTurn({ turnId: 't2', text: 'b', model: 'gpt-6.3-astra', permissionMode: 'supervised' })
    expect(fake.spawned).toHaveLength(before + 1)
    expect(fake.spawned.at(-1)?.sent.some((message) => message.method === 'thread/resume')).toBe(true)
    expect([...recorded.items.keys()].some((key) => key.includes('reopen'))).toBe(false)

    cache(['gpt-6-luna'], '0.169.0')
    await provider.status({ refresh: true })
    expect(models()).toEqual(['gpt-6.3-astra', 'gpt-6-luna'])

    cache(['gpt-6.4-sol', 'gpt-6.3-astra', 'gpt-6-luna'])
    await until(() => models().length === 3 || undefined)
    const spawns = fake.spawned.length
    await provider.status()
    expect(fake.spawned).toHaveLength(spawns + 1)
    expect(fake.spawned.at(-1)?.args).toContain(catalogArg)
    await provider.shutdown()
  })

  it('状态取工作台存的登录：没登录时写明怎么登录，登录后是邮箱和套餐', async () => {
    const { provider, auth, openai } = setup((message) => {
      if (message.method === 'account/read') return { account: null, requiresOpenaiAuth: false }
      if (message.method === 'model/list') return { data: [{ model: 'gpt-6-luna', isDefault: true }], nextCursor: null }
      return {}
    })
    const before = await provider.status({ refresh: true })
    expect(before).toMatchObject({ loggedIn: false, account: null })
    expect(codexErrorLink(before.problem ?? '')).toBe('settings')
    expect(before.codexAuth?.accounts).toEqual([])
    await signIn(auth, openai)
    const after = await provider.status()
    expect(after).toMatchObject({
      loggedIn: true,
      account: { email: 'friend@example.com', plan: 'plus' },
      problem: null,
    })
  })
})

describe('认 app-server 报的错', () => {
  it('401 和额度用完', () => {
    expect(codexErrorKind({ codexErrorInfo: { httpConnectionFailed: { httpStatusCode: 401 } } })).toBe('unauthorized')
    expect(codexErrorKind({ codexErrorInfo: { responseStreamDisconnected: { httpStatusCode: 401 } } })).toBe(
      'unauthorized',
    )
    expect(codexErrorKind({ codexErrorInfo: 'unauthorized' })).toBe('unauthorized')
    expect(codexErrorKind({ codexErrorInfo: 'usageLimitExceeded' })).toBe('usageLimit')
    expect(codexErrorKind({ message: 'x', additionalDetails: 'code subscription_sharing_usage_limit_exceeded' })).toBe(
      'usageLimit',
    )
    expect(codexErrorKind({ codexErrorInfo: { httpConnectionFailed: { httpStatusCode: 500 } } })).toBeNull()
    expect(codexErrorLink(codexApiKeyRejected())).toBe('settings')
    expect(CODEX_PLAN_SCOPE).toBe('chatgpt.tokens.use.direct')
  })
})
