import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { type Bilingual, copyOf, PLUGIN_TOKEN_HEADER } from '@dfs/contracts'
import { authCopy } from './copy/auth.ts'

export interface PluginIdentity {
  id: string
  name: Bilingual<string>
}

export type AuthConfig =
  | { plugin: PluginIdentity; mode: 'standalone'; token: string; port: number }
  | { plugin: PluginIdentity; mode: 'hosted'; token: string }

export interface GateRequest {
  method?: string
  url?: string
  headers: {
    cookie?: string
    origin?: string
    pluginToken?: string
  }
}

export type GateResult =
  | { kind: 'allow' }
  | { kind: 'redirect'; location: string; setCookie: string }
  | { kind: 'deny'; status: 401 | 403; message: string }

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

function headerValue(value: string | string[] | undefined) {
  return typeof value === 'string' ? value : undefined
}

export function gateRequestOf(req: IncomingMessage): GateRequest {
  return {
    method: req.method,
    url: req.url,
    headers: {
      cookie: req.headers.cookie,
      origin: req.headers.origin,
      pluginToken: headerValue(req.headers[PLUGIN_TOKEN_HEADER]),
    },
  }
}

const nameOf = (plugin: PluginIdentity) => copyOf(plugin.name)
export const DENY_NO_TOKEN = (plugin: PluginIdentity): string => copyOf(authCopy).noToken(nameOf(plugin))
export const DENY_BAD_TOKEN = (plugin: PluginIdentity): string => copyOf(authCopy).badToken(nameOf(plugin))
export const DENY_ORIGIN = (plugin: PluginIdentity): string => copyOf(authCopy).badOrigin(nameOf(plugin))
export const DENY_NOT_HOSTED = (plugin: PluginIdentity): string => copyOf(authCopy).notHosted(nameOf(plugin))

export function generateToken() {
  return randomBytes(24).toString('base64url')
}

export function cookieName(plugin: PluginIdentity, port: number) {
  return `dfs-${plugin.id}-${port}`
}

function digest(value: string) {
  return createHash('sha256').update(value).digest()
}

export function tokensEqual(given: string | null | undefined, expected: string) {
  if (!given) return false
  return timingSafeEqual(digest(given), digest(expected))
}

export function parseCookies(header: string | undefined) {
  const cookies = new Map<string, string>()
  if (!header) return cookies
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    const name = part.slice(0, index).trim()
    if (name && !cookies.has(name)) cookies.set(name, part.slice(index + 1).trim())
  }
  return cookies
}

export function allowedOrigins(port: number) {
  return [`http://127.0.0.1:${port}`, `http://localhost:${port}`]
}

export function isAllowedOrigin(origin: string | undefined, port: number) {
  return origin !== undefined && allowedOrigins(port).includes(origin)
}

type StandaloneConfig = Extract<AuthConfig, { mode: 'standalone' }>

export function hasCredential(req: GateRequest, config: StandaloneConfig) {
  return tokensEqual(parseCookies(req.headers.cookie).get(cookieName(config.plugin, config.port)), config.token)
}

export function sessionCookie(config: StandaloneConfig) {
  return `${cookieName(config.plugin, config.port)}=${config.token}; Path=/; HttpOnly; SameSite=Lax`
}

export function hasPluginToken(req: GateRequest, config: AuthConfig) {
  return tokensEqual(req.headers.pluginToken, config.token)
}

export function loopbackHeaders(config: AuthConfig): Record<string, string> {
  return config.mode === 'hosted'
    ? { [PLUGIN_TOKEN_HEADER]: config.token }
    : { cookie: `${cookieName(config.plugin, config.port)}=${config.token}` }
}

export function checkRequest(req: GateRequest, config: AuthConfig): GateResult {
  if (config.mode === 'hosted') {
    return hasPluginToken(req, config)
      ? { kind: 'allow' }
      : { kind: 'deny', status: 401, message: DENY_NOT_HOSTED(config.plugin) }
  }
  const method = (req.method ?? 'GET').toUpperCase()
  const url = new URL(req.url ?? '/', 'http://plugin.local')
  const queryToken = url.searchParams.get('token')
  if (queryToken !== null) {
    if ((method === 'GET' || method === 'HEAD') && tokensEqual(queryToken, config.token)) {
      url.searchParams.delete('token')
      return { kind: 'redirect', location: url.pathname + url.search, setCookie: sessionCookie(config) }
    }
    return { kind: 'deny', status: 401, message: DENY_BAD_TOKEN(config.plugin) }
  }
  if (!hasCredential(req, config)) return { kind: 'deny', status: 401, message: DENY_NO_TOKEN(config.plugin) }
  if (!SAFE_METHODS.has(method) && !isAllowedOrigin(req.headers.origin, config.port)) {
    return { kind: 'deny', status: 403, message: DENY_ORIGIN(config.plugin) }
  }
  return { kind: 'allow' }
}

export function checkUpgrade(req: GateRequest, config: AuthConfig) {
  if (config.mode === 'hosted') return hasPluginToken(req, config)
  if (!hasCredential(req, config)) return false
  return req.headers.origin === undefined || isAllowedOrigin(req.headers.origin, config.port)
}
