import { describe, expect, it } from 'vitest'
import { codexApiKeyRejected, codexUsageLimit } from '../../shared/codex-auth.ts'
import { AGY_AUTH_REQUIRED, agyFailure } from './antigravity-mapping.ts'
import { claudeFailure } from './claude.ts'
import { codexFailure } from './codex-mapping.ts'
import { bareBadRequest, failureOf, ProcessExitedError, RETRY_DELAYS_MS } from './failure.ts'
import { piFailure } from './pi-mapping.ts'

const BARE_400 = '{"error":{"message":"Bad Request","type":null,"code":null,"param":null},"status":400}'
const REASONED_400 =
  '{"error":{"message":"Invalid \'input[3].content\': empty array","type":"invalid_request_error","param":"input","code":"empty_array"},"status":400}'

describe('失败归类（按原文）', () => {
  it.each([
    ['HTTP 401 Unauthorized', 'auth', false],
    [
      '{"error":{"code":"insufficient_quota","message":"You exceeded your current quota"},"status":429}',
      'usage',
      false,
    ],
    ['429 {"error":{"type":"rate_limit_error","message":"slow down"}}', 'rateLimit', true],
    ['{"error":{"code":"context_length_exceeded","message":"too long"}}', 'contextWindow', false],
    [BARE_400, 'badRequest', true],
    [REASONED_400, 'badRequest', false],
    ['Request failed with status code 503', 'server', true],
    ['Overloaded', 'server', true],
    ['read ECONNRESET', 'network', true],
    ['fetch failed', 'network', true],
    ['something odd happened', 'unknown', false],
  ] as const)('%s → %s', (raw, kind, retryable) => {
    expect(failureOf(raw)).toMatchObject({ kind, retryable })
  })

  it('不带具体原因的 400：message 为空或只是 Bad Request，type、code、param 全空', () => {
    expect(bareBadRequest(BARE_400)).toBe(true)
    expect(bareBadRequest('unexpected status 400 Bad Request')).toBe(true)
    expect(bareBadRequest('{"error":{"message":"","type":null}}')).toBe(true)
    expect(bareBadRequest(REASONED_400)).toBe(false)
    expect(bareBadRequest('{"error":{"message":"Bad Request","type":"invalid_request_error"}}')).toBe(false)
    expect(bareBadRequest('400 model gpt-x does not exist')).toBe(false)
  })

  it('原因未知且第一行是工作台写的中文时，第一行当原因；英文原话不当原因', () => {
    expect(failureOf('工作台已重启，本轮未完成')).toMatchObject({ kind: 'unknown', reason: '工作台已重启，本轮未完成' })
    expect(failureOf('weird').reason).toBeNull()
  })

  it('重试最多 5 次，间隔递增', () => {
    expect(RETRY_DELAYS_MS).toEqual([5_000, 15_000, 30_000, 60_000, 120_000])
  })
})

describe('各家映射到同一份归类', () => {
  const codex = (codexErrorInfo: unknown, message = 'error') => codexFailure({ message, codexErrorInfo })

  it('Codex：codexErrorInfo 优先，详情带上 codexErrorInfo 和 additionalDetails', () => {
    expect(codex('unauthorized').kind).toBe('auth')
    expect(codex('usageLimitExceeded').kind).toBe('usage')
    expect(codex({ responseStreamConnectionFailed: { httpStatusCode: 429 } }).kind).toBe('rateLimit')
    expect(codex('contextWindowExceeded')).toMatchObject({ kind: 'contextWindow', retryable: false })
    expect(codex('badRequest', BARE_400)).toMatchObject({ kind: 'badRequest', retryable: true, status: 400 })
    expect(codex('badRequest', REASONED_400)).toMatchObject({ kind: 'badRequest', retryable: false })
    expect(codex('serverOverloaded')).toMatchObject({ kind: 'server', retryable: true })
    expect(codex({ responseStreamDisconnected: { httpStatusCode: 502 } })).toMatchObject({
      kind: 'server',
      status: 502,
    })
    expect(codex({ httpConnectionFailed: { httpStatusCode: null } })).toMatchObject({
      kind: 'network',
      retryable: true,
    })
    expect(codexFailure({ message: 'x', codexErrorInfo: 'other', additionalDetails: 'more' }).detail).toBe(
      'codexErrorInfo: "other"\nmore',
    )
  })

  it('Codex：登录失效、额度用完用工作台写的原因，带下一步', () => {
    const usage = codexFailure(
      { message: 'limit', codexErrorInfo: 'usageLimitExceeded' },
      `${codexUsageLimit()}\nlimit`,
    )
    expect(usage).toMatchObject({ kind: 'usage', retryable: false, action: 'usage', reason: codexUsageLimit() })
    const auth = codexFailure({ message: '401', codexErrorInfo: 'unauthorized' }, `${codexApiKeyRejected()}\n401`)
    expect(auth).toMatchObject({ kind: 'auth', retryable: false, action: 'settings', reason: codexApiKeyRejected() })
  })

  it('Claude：结果的 HTTP 状态和助手消息的 error 字段', () => {
    const claude = (raw: string, status: number | null = null, error: string | null = null) =>
      claudeFailure(raw, status, error)
    expect(claude('API Error: 401 {"type":"error","error":{"type":"authentication_error"}}').kind).toBe('auth')
    expect(claude('Credit balance is too low', null, 'billing_error').kind).toBe('usage')
    expect(claude('slow down', 429, 'rate_limit')).toMatchObject({ kind: 'rateLimit', retryable: true })
    expect(claude('Prompt is too long').kind).toBe('contextWindow')
    expect(claude('API Error: 400 {"error":{"type":"invalid_request_error","message":"messages: bad"}}')).toMatchObject(
      { kind: 'badRequest', retryable: false },
    )
    expect(claude('API Error: 529 Overloaded', null, 'overloaded')).toMatchObject({ kind: 'server', retryable: true })
    expect(claude('Connection error: fetch failed')).toMatchObject({ kind: 'network', retryable: true })
    expect(claude('x').service).toBe('Anthropic')
  })

  it('Antigravity：-32000 是要登录，别的看 message 和 data', () => {
    expect(agyFailure({ code: AGY_AUTH_REQUIRED, message: 'auth required' }, '在终端中运行 agy 登录')).toMatchObject({
      kind: 'auth',
      reason: '在终端中运行 agy 登录',
      retryable: false,
    })
    const agy = (message: string, data?: unknown) => agyFailure({ code: -32603, message, data }, '')
    expect(agy('Internal error', 'quota exceeded for this project').kind).toBe('usage')
    expect(agy('Internal error', 'HTTP 429 Too Many Requests')).toMatchObject({ kind: 'rateLimit', retryable: true })
    expect(agy('Internal error', 'input is too long for the model').kind).toBe('contextWindow')
    expect(agy('Internal error', BARE_400)).toMatchObject({ kind: 'badRequest', retryable: true })
    expect(agy('Internal error', 'status 503 Service Unavailable')).toMatchObject({ kind: 'server', retryable: true })
    expect(agy('Internal error', 'connection reset')).toMatchObject({ kind: 'network', retryable: true })
    expect(agy('Internal error', 'status 401').kind).toBe('auth')
    expect(agyFailure(new ProcessExitedError('agy acp exited (0)'), '')).toMatchObject({
      kind: 'exited',
      retryable: true,
    })
  })

  it('Pi：厂商的状态和 code，抹掉像密钥的字样', () => {
    const pi = (raw: string, provider = 'openai') => piFailure(raw, provider)
    expect(pi('401 invalid api key').failure.kind).toBe('auth')
    expect(pi('{"code":"insufficient_quota"}', '').failure).toMatchObject({ kind: 'usage', service: null })
    expect(pi('429 {"error":{"type":"rate_limit_error","message":"slow down"}}', 'anthropic').failure).toMatchObject({
      kind: 'rateLimit',
      service: 'anthropic',
      status: 429,
    })
    expect(pi('{"error":{"code":"context_length_exceeded"}}').failure.kind).toBe('contextWindow')
    expect(pi(REASONED_400).failure).toMatchObject({ kind: 'badRequest', retryable: false })
    expect(pi('Request failed with status code 503', 'openrouter').failure.kind).toBe('server')
    expect(pi('Connection error.').failure).toMatchObject({ kind: 'network', retryable: true })
    expect(pi('bad key xk_0000aaaa1111bbbb2222').error).toBe('bad key …')
  })
})
