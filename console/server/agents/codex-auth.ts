import { createHash, createPublicKey, randomBytes, randomUUID, verify as verifySignature } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { copyOf } from '@dfs/contracts'
import type { CodexAuthMethod, CodexAuthState } from '../../shared/api.ts'
import { codexAuthCopy } from '../copy/agents/codex-auth.ts'
import type { SecretStore } from '../secrets.ts'
import { CLIENT_NAME } from './env.ts'

export const CODEX_ISSUER = 'https://auth.openai.com'
export const CODEX_DISCOVERY_URL = `${CODEX_ISSUER}/.well-known/openid-configuration`
export const CODEX_AUTHORIZE_URL = `${CODEX_ISSUER}/api/accounts/authorize`
export const CODEX_TOKEN_URL = `${CODEX_ISSUER}/api/accounts/oauth/token`
export const CODEX_RESOURCE = 'https://api.openai.com/v1'
export const CODEX_PLAN_SCOPE = 'chatgpt.tokens.use.direct'
export const CODEX_SCOPE = `openid profile email offline_access resource.invoke ${CODEX_PLAN_SCOPE}`
const DYNAMIC_CLIENT = 'dynamic_agent_client'
const CALLBACK_PATH = '/auth/callback'
const AUTH_SECRET = 'codex.chatgpt'
const API_KEY_SECRET = 'codex.apiKey'
const FLOW_TIMEOUT_MS = 10 * 60_000
const PASTE_MAX = 8000
const HTTP_TIMEOUT_MS = 20_000
export const CODEX_RENEW_MARGIN_MS = 20 * 60_000
const UNUSABLE_REFRESH = new Set([
  'invalid_grant',
  'invalid_refresh_token',
  'token_expired',
  'refresh_token_expired',
  'refresh_token_invalidated',
  'refresh_token_reused',
])

export const CODEX_SIGNED_OUT = (): string => copyOf(codexAuthCopy).signedOut
export const CODEX_LOGIN_LOST = (): string => copyOf(codexAuthCopy).loginLost
export const CODEX_SIGN_IN_HINT = (): string => copyOf(codexAuthCopy).signInHint
export const CODEX_SIGNED_OUT_PROBLEM = (): string =>
  copyOf(codexAuthCopy).signedOutHint(CODEX_SIGNED_OUT(), CODEX_SIGN_IN_HINT())

export class CodexAuthError extends Error {
  readonly kind: 'signedOut' | 'lost' | 'transient'

  constructor(kind: 'signedOut' | 'lost' | 'transient', message: string) {
    super(message)
    this.kind = kind
  }
}

export interface CodexCredential {
  method: CodexAuthMethod
  token: string
  clientId: string | null
}

interface Account {
  clientId: string
  subject: string
  email: string | null
  plan: string | null
  redirectUri: string
  scopes: string[]
  idToken: string | null
  accessToken: string | null
  refreshToken: string | null
  expiresAt: number | null
  earliestRefreshAt: number | null
  savedAt: number | null
}

interface Stored {
  version: 1
  hostId: string
  method: CodexAuthMethod | null
  activeClientId: string | null
  accounts: Account[]
}

interface Discovery {
  issuer: string
  jwks_uri: string
  revocation_endpoint?: string
}

interface Flow {
  id: string
  server: Server
  timer: NodeJS.Timeout
  authUrl: string
  state: string
  nonce: string
  verifier: string
  redirectUri: string
  registered: Account | null
  startedAt: number
  done: boolean
  outcome: 'pending' | 'redeemed' | 'expired' | 'over'
}

interface TokenResponse {
  access_token: string
  refresh_token?: string
  id_token?: string
  token_type: string
  expires_in: number
  scope: string
  earliest_refresh_at?: number | string
}

type Fetch = typeof fetch

export interface CodexAuthOptions {
  secrets: SecretStore
  onChange?: (event?: 'signedIn') => void
  fetch?: Fetch
  now?: () => number
  discoveryUrl?: string
  authorizeUrl?: string
  tokenUrl?: string
  issuer?: string
  flowTimeoutMs?: number
}

function base64url(buffer: Buffer) {
  return buffer.toString('base64url')
}

function randomToken(bytes: number) {
  return base64url(randomBytes(bytes))
}

function decodeJwtPart(part: string) {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>
}

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function earliest(value: number | string | undefined) {
  if (value === undefined) return null
  const time = typeof value === 'number' ? value * 1000 : Date.parse(value)
  return Number.isFinite(time) ? time : null
}

function planOf(claims: Record<string, unknown>) {
  const auth = claims['https://api.openai.com/auth'] as Record<string, unknown> | undefined
  return text(auth?.chatgpt_plan_type) || null
}

const PAGE_STYLE =
  'body{font:15px/1.6 system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem;color:#222}@media(prefers-color-scheme:dark){body{background:#111;color:#eee}}'

function callbackPage(ok: boolean, message: string) {
  const escaped = message.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${ok ? copyOf(codexAuthCopy).done : copyOf(codexAuthCopy).notDone}</title><style>${PAGE_STYLE}</style></head><body><h1>${ok ? copyOf(codexAuthCopy).done : copyOf(codexAuthCopy).notDone}</h1><p>${escaped}</p></body></html>`
}

export function pastedCallbackOf(text: string, redirectUri: string | null) {
  const trimmed = text.trim()
  if (!trimmed || trimmed.length > PASTE_MAX) return null
  let url: URL
  try {
    url = new URL(/^[a-z][\w+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' || url.pathname !== CALLBACK_PATH) return null
  if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return null
  if (redirectUri && url.port !== new URL(redirectUri).port) return null
  return url
}

export class CodexAuth {
  readonly #secrets: SecretStore
  readonly #onChange: NonNullable<CodexAuthOptions['onChange']>
  readonly #fetch: Fetch
  readonly #now: () => number
  readonly #discoveryUrl: string
  readonly #authorizeUrl: string
  readonly #tokenUrl: string
  readonly #issuer: string
  readonly #flowTimeoutMs: number
  #flow: Flow | null = null
  #error: string | null = null
  #notice: string | null = null
  #discovery: Discovery | null = null
  #keys: { at: number; keys: Record<string, unknown>[] } | null = null
  #lock: Promise<unknown> = Promise.resolve()

  constructor(options: CodexAuthOptions) {
    this.#secrets = options.secrets
    this.#onChange = options.onChange ?? (() => {})
    this.#fetch = options.fetch ?? fetch
    this.#now = options.now ?? Date.now
    this.#discoveryUrl = options.discoveryUrl ?? CODEX_DISCOVERY_URL
    this.#authorizeUrl = options.authorizeUrl ?? CODEX_AUTHORIZE_URL
    this.#tokenUrl = options.tokenUrl ?? CODEX_TOKEN_URL
    this.#issuer = options.issuer ?? CODEX_ISSUER
    this.#flowTimeoutMs = options.flowTimeoutMs ?? FLOW_TIMEOUT_MS
  }

  #stored(): Stored | null {
    const raw = this.#secrets.get(AUTH_SECRET)
    if (raw) {
      try {
        const stored = JSON.parse(raw) as Stored
        if (stored.version === 1 && Array.isArray(stored.accounts) && stored.hostId) return stored
      } catch {}
    }
    return null
  }

  #read(): Stored {
    const stored = this.#stored()
    if (stored) return stored
    const fresh: Stored = {
      version: 1,
      hostId: `urn:uuid:${randomUUID()}`,
      method: null,
      activeClientId: null,
      accounts: [],
    }
    this.#write(fresh)
    return fresh
  }

  #write(stored: Stored) {
    this.#secrets.set(AUTH_SECRET, JSON.stringify(stored))
  }

  #serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#lock.then(task, task)
    this.#lock = run.catch(() => {})
    return run
  }

  state(): CodexAuthState {
    const stored = this.#read()
    return {
      method: stored.method,
      apiKey: this.#secrets.has(API_KEY_SECRET),
      accounts: stored.accounts.map((account) => ({
        clientId: account.clientId,
        email: account.email,
        plan: account.plan,
        signedIn: Boolean(account.accessToken),
        active: stored.activeClientId === account.clientId,
        planUsage: account.scopes.includes(CODEX_PLAN_SCOPE),
      })),
      pending:
        this.#flow && !this.#flow.done
          ? { flowId: this.#flow.id, url: this.#flow.authUrl, startedAt: this.#flow.startedAt }
          : null,
      error: this.#error,
      notice: this.#notice,
    }
  }

  summary(): { usable: boolean; email: string | null; plan: string | null; problem: string | null } {
    const stored = this.#read()
    if (stored.method === 'apiKey') {
      return this.#secrets.has(API_KEY_SECRET)
        ? { usable: true, email: null, plan: 'API key', problem: null }
        : { usable: false, email: null, plan: null, problem: CODEX_SIGNED_OUT_PROBLEM() }
    }
    const active = stored.accounts.find((account) => account.clientId === stored.activeClientId)
    if (!active?.accessToken) {
      const lost = this.#notice && stored.method === 'chatgpt' ? this.#notice : null
      return { usable: false, email: null, plan: null, problem: lost ?? CODEX_SIGNED_OUT_PROBLEM() }
    }
    if (!active.scopes.includes(CODEX_PLAN_SCOPE)) {
      return {
        usable: false,
        email: active.email,
        plan: active.plan,
        problem: copyOf(codexAuthCopy).noPlan,
      }
    }
    return { usable: true, email: active.email, plan: active.plan, problem: null }
  }

  async start(options: { clientId?: string } = {}): Promise<{ flowId: string }> {
    this.cancel()
    if (this.#flow) this.#shut(this.#flow)
    const stored = this.#read()
    const registered = options.clientId
      ? (stored.accounts.find((account) => account.clientId === options.clientId) ?? null)
      : null
    if (options.clientId && !registered) throw new Error(copyOf(codexAuthCopy).noAccount)
    const state = randomToken(32)
    const nonce = randomToken(32)
    const verifier = randomToken(64)
    const challenge = base64url(createHash('sha256').update(verifier).digest())
    const flow: Flow = {
      id: randomUUID(),
      server: createServer(),
      timer: setTimeout(() => this.#expire(flow), this.#flowTimeoutMs),
      authUrl: '',
      state,
      nonce,
      verifier,
      redirectUri: '',
      registered,
      startedAt: this.#now(),
      done: false,
      outcome: 'pending',
    }
    flow.timer.unref?.()
    flow.server.on('request', (request, response) => void this.#callback(flow, request, response))
    await new Promise<void>((resolve, reject) => {
      flow.server.once('error', reject)
      flow.server.listen(0, '127.0.0.1', () => resolve())
    }).catch((error: Error) => {
      clearTimeout(flow.timer)
      throw new Error(copyOf(codexAuthCopy).noPort(error.message))
    })
    flow.server.unref()
    const address = flow.server.address()
    const port = address && typeof address === 'object' ? address.port : 0
    flow.redirectUri = `http://127.0.0.1:${port}${CALLBACK_PATH}`
    const params = new URLSearchParams({
      client_id: registered?.clientId ?? DYNAMIC_CLIENT,
      ...(registered ? {} : { agent_name_hint: CLIENT_NAME }),
      ext_agent_host_id: stored.hostId,
      ...(registered?.idToken ? { id_token_hint: registered.idToken } : {}),
      ...(registered?.email ? { login_hint: registered.email } : {}),
      ...(registered && !registered.scopes.includes(CODEX_PLAN_SCOPE) ? { prompt: 'consent' } : {}),
      response_type: 'code',
      redirect_uri: flow.redirectUri,
      scope: CODEX_SCOPE,
      resource: CODEX_RESOURCE,
      state,
      nonce,
      code_challenge_method: 'S256',
      code_challenge: challenge,
    })
    flow.authUrl = `${this.#authorizeUrl}?${params.toString()}`
    this.#flow = flow
    this.#error = null
    this.#onChange()
    return { flowId: flow.id }
  }

  authorizationUrl(flowId: string) {
    const flow = this.#flow
    return flow && !flow.done && flow.id === flowId ? flow.authUrl : null
  }

  cancel() {
    const flow = this.#flow
    if (!flow || flow.done) return
    this.#close(flow)
    this.#onChange()
  }

  #close(flow: Flow) {
    flow.done = true
    if (flow.outcome === 'pending') flow.outcome = 'over'
    this.#shut(flow)
  }

  #shut(flow: Flow) {
    clearTimeout(flow.timer)
    flow.server.closeAllConnections?.()
    flow.server.close()
  }

  #expire(flow: Flow) {
    if (flow.done) return
    flow.outcome = 'expired'
    this.#fail(flow, copyOf(codexAuthCopy).authTimeout)
  }

  #fail(flow: Flow, message: string) {
    if (flow.done) return
    this.#close(flow)
    this.#failed(flow, message)
  }

  #failed(flow: Flow, message: string) {
    if (this.#flow === flow) this.#error = message
    this.#onChange()
  }

  async #callback(flow: Flow, request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    if (request.method !== 'GET' || url.pathname !== CALLBACK_PATH) {
      response.writeHead(404).end()
      return
    }
    const headers = {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
    }
    if (flow.done) {
      const redeemed = flow.outcome === 'redeemed' && url.searchParams.get('state') === flow.state
      response
        .writeHead(410, headers)
        .end(
          redeemed
            ? callbackPage(true, copyOf(codexAuthCopy).alreadyDone)
            : callbackPage(false, copyOf(codexAuthCopy).loginOver),
        )
      return
    }
    if (url.searchParams.get('state') !== flow.state) {
      response.writeHead(400, headers).end(callbackPage(false, copyOf(codexAuthCopy).wrongCallback))
      return
    }
    let page: string
    try {
      await this.#redeem(flow, url)
      page = callbackPage(true, copyOf(codexAuthCopy).closePage)
    } catch (error) {
      page = callbackPage(false, (error as Error).message)
    }
    response.writeHead(200, { ...headers, connection: 'close' }).end(page, () => this.#close(flow))
  }

  async #redeem(flow: Flow, url: URL) {
    flow.done = true
    flow.outcome = 'redeemed'
    clearTimeout(flow.timer)
    try {
      await this.#complete(flow, url)
    } catch (error) {
      flow.outcome = 'over'
      this.#failed(flow, (error as Error).message)
      throw error
    }
  }

  async paste(text: string) {
    const flow = this.#flow
    const url = pastedCallbackOf(text, flow?.redirectUri ?? null)
    if (!url) throw new Error(copyOf(codexAuthCopy).pasteNotCallback)
    const state = url.searchParams.get('state')
    if (!flow || state !== flow.state) {
      throw new Error(flow && !flow.done ? copyOf(codexAuthCopy).pasteWrongState : copyOf(codexAuthCopy).pasteNoLogin)
    }
    if (flow.outcome === 'redeemed') throw new Error(copyOf(codexAuthCopy).alreadyDone)
    if (flow.outcome === 'expired') throw new Error(copyOf(codexAuthCopy).pasteExpired)
    if (flow.done) throw new Error(copyOf(codexAuthCopy).loginOver)
    await this.#redeem(flow, url).catch(() => {})
    const left = flow.startedAt + this.#flowTimeoutMs - this.#now()
    flow.timer = setTimeout(() => this.#shut(flow), Math.max(0, left))
    flow.timer.unref?.()
  }

  async #complete(flow: Flow, url: URL) {
    const error = url.searchParams.get('error')
    if (error) {
      throw new Error(
        error === 'access_denied' ? copyOf(codexAuthCopy).cancelled : copyOf(codexAuthCopy).notAuthorized(error),
      )
    }
    const code = url.searchParams.get('code')
    const returned = url.searchParams.get('client_id')
    const registered = flow.registered
    if (registered && returned && returned !== registered.clientId) {
      throw new Error(copyOf(codexAuthCopy).registrationMismatch)
    }
    const clientId = registered?.clientId ?? returned
    if (!code || !clientId?.startsWith('oaiapp_')) throw new Error(copyOf(codexAuthCopy).registrationIncomplete)
    const tokens = await this.#exchange(
      new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        code,
        code_verifier: flow.verifier,
        redirect_uri: flow.redirectUri,
        resource: CODEX_RESOURCE,
      }),
      'code',
    )
    if (!tokens.id_token) throw new Error(copyOf(codexAuthCopy).noIdentity)
    if (tokens.token_type.toLowerCase() !== 'bearer') throw new Error(copyOf(codexAuthCopy).badTokenType)
    const claims = await this.#verifyIdToken(tokens.id_token, clientId, flow.nonce)
    const subject = text(claims.sub)
    if (registered && registered.subject !== subject) {
      throw new Error(copyOf(codexAuthCopy).otherAccount)
    }
    const scopes = tokens.scope.split(/\s+/).filter(Boolean)
    const now = this.#now()
    const account: Account = {
      clientId,
      subject,
      email: text(claims.email) || null,
      plan: planOf(claims),
      redirectUri: flow.redirectUri,
      scopes,
      idToken: tokens.id_token,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token ?? null,
      expiresAt: now + tokens.expires_in * 1000,
      earliestRefreshAt: earliest(tokens.earliest_refresh_at),
      savedAt: now,
    }
    await this.#serial(async () => {
      const stored = this.#read()
      stored.accounts = [...stored.accounts.filter((entry) => entry.clientId !== clientId), account]
      if (scopes.includes(CODEX_PLAN_SCOPE)) {
        stored.activeClientId = clientId
        stored.method = 'chatgpt'
      }
      this.#write(stored)
    })
    this.#notice = null
    if (!scopes.includes(CODEX_PLAN_SCOPE)) {
      this.#error = copyOf(codexAuthCopy).noPlanLater
      this.#onChange()
      throw new Error(this.#error)
    }
    this.#onChange('signedIn')
  }

  async #request(url: string, body: URLSearchParams) {
    return this.#fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: body.toString(),
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    })
  }

  async #exchange(body: URLSearchParams, grant: 'code' | 'refresh'): Promise<TokenResponse> {
    let response: Response
    try {
      response = await this.#request(this.#tokenUrl, body)
    } catch {
      throw new CodexAuthError('transient', copyOf(codexAuthCopy).unreachable)
    }
    const raw = (await response.json().catch(() => null)) as Record<string, unknown> | null
    if (!response.ok) {
      const code = text(raw?.error)
      if (grant === 'refresh' && UNUSABLE_REFRESH.has(code)) {
        throw new CodexAuthError('lost', copyOf(codexAuthCopy).revoked(CODEX_LOGIN_LOST()))
      }
      if (code === 'invalid_client') {
        throw new CodexAuthError('lost', copyOf(codexAuthCopy).unregistered(CODEX_LOGIN_LOST()))
      }
      if (grant === 'code' && code === 'invalid_grant') throw new Error(copyOf(codexAuthCopy).codeExpired)
      if (response.status === 408 || response.status === 429 || response.status >= 500) {
        throw new CodexAuthError('transient', copyOf(codexAuthCopy).unavailable)
      }
      throw new CodexAuthError(
        grant === 'refresh' ? 'lost' : 'transient',
        copyOf(codexAuthCopy).rejected(code || response.status),
      )
    }
    if (!raw || !text(raw.access_token) || typeof raw.expires_in !== 'number' || !text(raw.token_type)) {
      throw new CodexAuthError('transient', copyOf(codexAuthCopy).incompleteTokens)
    }
    return {
      access_token: text(raw.access_token),
      refresh_token: text(raw.refresh_token) || undefined,
      id_token: text(raw.id_token) || undefined,
      token_type: text(raw.token_type),
      expires_in: raw.expires_in,
      scope: text(raw.scope),
      earliest_refresh_at: raw.earliest_refresh_at as number | string | undefined,
    }
  }

  async #discover(): Promise<Discovery> {
    if (this.#discovery) return this.#discovery
    const response = await this.#fetch(this.#discoveryUrl, { signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) }).catch(
      () => null,
    )
    const raw = response?.ok ? ((await response.json().catch(() => null)) as Record<string, unknown> | null) : null
    const discovery: Discovery = {
      issuer: text(raw?.issuer),
      jwks_uri: text(raw?.jwks_uri),
      revocation_endpoint: text(raw?.revocation_endpoint) || undefined,
    }
    if (!discovery.issuer || !discovery.jwks_uri) throw new Error(copyOf(codexAuthCopy).unreachable)
    const origins = [discovery.jwks_uri, discovery.revocation_endpoint].filter(Boolean) as string[]
    if (
      discovery.issuer !== this.#issuer ||
      origins.some((url) => new URL(url).origin !== new URL(this.#issuer).origin)
    ) {
      throw new Error(copyOf(codexAuthCopy).badConfig)
    }
    this.#discovery = discovery
    return discovery
  }

  async #jwks(force: boolean) {
    if (!force && this.#keys && this.#now() - this.#keys.at < 10 * 60_000) return this.#keys.keys
    const { jwks_uri } = await this.#discover()
    const response = await this.#fetch(jwks_uri, { signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) }).catch(() => null)
    const raw = response?.ok ? ((await response.json().catch(() => null)) as { keys?: unknown } | null) : null
    if (!raw || !Array.isArray(raw.keys)) throw new Error(copyOf(codexAuthCopy).noKeys)
    this.#keys = { at: this.#now(), keys: raw.keys as Record<string, unknown>[] }
    return this.#keys.keys
  }

  async #verifyIdToken(token: string, clientId: string, nonce: string) {
    const parts = token.split('.')
    if (parts.length !== 3) throw new Error(copyOf(codexAuthCopy).badIdentity)
    const [headerPart = '', payloadPart = '', signaturePart = ''] = parts
    const header = decodeJwtPart(headerPart)
    const claims = decodeJwtPart(payloadPart)
    const alg = text(header.alg)
    if (alg !== 'RS256' && alg !== 'ES256') throw new Error(copyOf(codexAuthCopy).unknownAlgorithm)
    const kid = text(header.kid)
    let keys = await this.#jwks(false)
    let jwk = keys.find((key) => key.kid === kid)
    if (!jwk) {
      keys = await this.#jwks(true)
      jwk = keys.find((key) => key.kid === kid)
    }
    if (!jwk) throw new Error(copyOf(codexAuthCopy).noKeyForIdentity)
    const key = createPublicKey({ key: jwk as never, format: 'jwk' })
    const valid = verifySignature(
      'sha256',
      Buffer.from(`${headerPart}.${payloadPart}`),
      alg === 'ES256' ? { key, dsaEncoding: 'ieee-p1363' } : key,
      Buffer.from(signaturePart, 'base64url'),
    )
    const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
    const now = this.#now() / 1000
    if (
      !valid ||
      claims.iss !== this.#issuer ||
      !audience.includes(clientId) ||
      typeof claims.exp !== 'number' ||
      claims.exp < now - 5 ||
      claims.nonce !== nonce ||
      !text(claims.sub)
    ) {
      throw new Error(copyOf(codexAuthCopy).badSignature)
    }
    return claims
  }

  isCurrent(credential: CodexCredential) {
    const stored = this.#stored()
    if (!stored || stored.method !== credential.method) return false
    if (credential.method === 'apiKey') return this.#secrets.get(API_KEY_SECRET) === credential.token
    if (!credential.clientId || credential.clientId !== stored.activeClientId) return false
    const account = stored.accounts.find((entry) => entry.clientId === credential.clientId)
    return (
      account?.accessToken === credential.token &&
      (account.expiresAt ?? 0) > this.#now() &&
      account.scopes.includes(CODEX_PLAN_SCOPE)
    )
  }

  credential(): Promise<CodexCredential> {
    return this.#serial(async () => {
      const stored = this.#read()
      if (stored.method === 'apiKey') {
        const key = this.#secrets.get(API_KEY_SECRET)
        if (!key) throw new CodexAuthError('signedOut', CODEX_SIGNED_OUT_PROBLEM())
        return { method: 'apiKey', token: key, clientId: null }
      }
      const account = stored.accounts.find((entry) => entry.clientId === stored.activeClientId)
      if (!account?.accessToken) {
        throw new CodexAuthError('signedOut', this.#notice ?? CODEX_SIGNED_OUT_PROBLEM())
      }
      if (!account.scopes.includes(CODEX_PLAN_SCOPE)) {
        throw new CodexAuthError('signedOut', this.summary().problem ?? CODEX_SIGNED_OUT_PROBLEM())
      }
      const now = this.#now()
      const expiresAt = account.expiresAt ?? 0
      if (expiresAt - now > CODEX_RENEW_MARGIN_MS) return this.#use(account)
      if (account.earliestRefreshAt !== null && account.earliestRefreshAt > now && expiresAt > now) {
        return this.#use(account)
      }
      if (!account.refreshToken) {
        if (expiresAt > now) return this.#use(account)
        this.#lose(stored, account, copyOf(codexAuthCopy).expired(CODEX_LOGIN_LOST()))
        throw new CodexAuthError('lost', this.#notice ?? CODEX_LOGIN_LOST())
      }
      let tokens: TokenResponse
      try {
        tokens = await this.#exchange(
          new URLSearchParams({
            grant_type: 'refresh_token',
            client_id: account.clientId,
            refresh_token: account.refreshToken,
            resource: CODEX_RESOURCE,
          }),
          'refresh',
        )
      } catch (error) {
        const failure =
          error instanceof CodexAuthError ? error : new CodexAuthError('transient', (error as Error).message)
        if (failure.kind === 'lost') {
          this.#lose(stored, account, failure.message)
          throw failure
        }
        if (expiresAt > this.#now()) return this.#use(account)
        throw new CodexAuthError('transient', copyOf(codexAuthCopy).refreshFailed(failure.message))
      }
      if (!tokens.refresh_token || tokens.token_type.toLowerCase() !== 'bearer') {
        this.#lose(stored, account, copyOf(codexAuthCopy).badRefresh(CODEX_LOGIN_LOST()))
        throw new CodexAuthError('lost', this.#notice ?? CODEX_LOGIN_LOST())
      }
      const renewed = this.#now()
      account.accessToken = tokens.access_token
      account.refreshToken = tokens.refresh_token
      account.expiresAt = renewed + tokens.expires_in * 1000
      account.earliestRefreshAt = earliest(tokens.earliest_refresh_at)
      account.scopes = tokens.scope ? tokens.scope.split(/\s+/).filter(Boolean) : account.scopes
      account.savedAt = renewed
      this.#write(stored)
      if (!account.scopes.includes(CODEX_PLAN_SCOPE)) {
        throw new CodexAuthError('signedOut', this.summary().problem ?? CODEX_SIGNED_OUT_PROBLEM())
      }
      return this.#use(account)
    })
  }

  #use(account: Account): CodexCredential {
    return { method: 'chatgpt', token: account.accessToken ?? '', clientId: account.clientId }
  }

  #lose(stored: Stored, account: Account, message: string) {
    account.accessToken = null
    account.refreshToken = null
    account.expiresAt = null
    account.earliestRefreshAt = null
    this.#write(stored)
    this.#notice = message
    this.#onChange()
  }

  unauthorized(credential: CodexCredential): 'expired' | 'lost' | 'apiKey' {
    if (credential.method === 'apiKey') return 'apiKey'
    const stored = this.#read()
    const account = stored.accounts.find((entry) => entry.clientId === credential.clientId)
    if (!account || account.accessToken !== credential.token) return 'expired'
    if ((account.expiresAt ?? 0) <= this.#now()) return 'expired'
    this.#lose(stored, account, copyOf(codexAuthCopy).refused(CODEX_LOGIN_LOST()))
    return 'lost'
  }

  logout(): Promise<string | null> {
    return this.#serial(async () => {
      const stored = this.#read()
      const account = stored.accounts.find((entry) => entry.clientId === stored.activeClientId)
      let warning: string | null = null
      if (account) warning = await this.#signOut(stored, account)
      stored.activeClientId = null
      this.#write(stored)
      this.#notice = null
      this.#error = null
      this.#onChange()
      return warning
    })
  }

  remove(clientId: string): Promise<string | null> {
    return this.#serial(async () => {
      const stored = this.#read()
      const account = stored.accounts.find((entry) => entry.clientId === clientId)
      if (!account) return null
      const warning = await this.#signOut(stored, account)
      stored.accounts = stored.accounts.filter((entry) => entry.clientId !== clientId)
      if (stored.activeClientId === clientId) stored.activeClientId = null
      this.#write(stored)
      this.#onChange()
      return warning
    })
  }

  async #signOut(stored: Stored, account: Account) {
    const refreshToken = account.refreshToken
    account.accessToken = null
    account.refreshToken = null
    account.idToken = null
    account.expiresAt = null
    account.earliestRefreshAt = null
    this.#write(stored)
    if (!refreshToken) return null
    const confirmed = await this.#revoke(account.clientId, refreshToken)
    return confirmed ? null : copyOf(codexAuthCopy).revokeUnconfirmed
  }

  async #revoke(clientId: string, refreshToken: string) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const { revocation_endpoint } = await this.#discover()
        if (!revocation_endpoint) return false
        const response = await this.#request(
          revocation_endpoint,
          new URLSearchParams({ token: refreshToken, token_type_hint: 'refresh_token', client_id: clientId }),
        )
        if (response.status === 200) return true
        if (response.status < 500) return false
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 250 : 1000))
    }
    return false
  }

  setApiKey(value: string) {
    const key = value.trim()
    if (!key) throw new Error(copyOf(codexAuthCopy).keyEmpty)
    if (key.length > 1000 || /\s/.test(key)) throw new Error(copyOf(codexAuthCopy).keyFormat)
    this.#secrets.set(API_KEY_SECRET, key)
    const stored = this.#read()
    stored.method = 'apiKey'
    this.#write(stored)
    this.#onChange()
  }

  clearApiKey() {
    this.#secrets.remove(API_KEY_SECRET)
    const stored = this.#read()
    if (stored.method === 'apiKey') stored.method = stored.activeClientId ? 'chatgpt' : null
    this.#write(stored)
    this.#onChange()
  }

  setMethod(method: CodexAuthMethod) {
    const stored = this.#read()
    if (method === 'apiKey' && !this.#secrets.has(API_KEY_SECRET)) throw new Error(copyOf(codexAuthCopy).noKey)
    stored.method = method
    this.#write(stored)
    this.#onChange()
  }

  dismissError() {
    this.#error = null
    this.#onChange()
  }

  shutdown() {
    const flow = this.#flow
    if (flow && !flow.done) this.#close(flow)
  }
}
