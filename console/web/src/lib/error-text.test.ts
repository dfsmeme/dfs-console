import { errorParts } from '@dfs/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentFailure } from '../../../shared/api'
import { ApiError, api, BAD_RESPONSE, UNREACHABLE } from './api'
import { failureText, failureTitle, turnErrorText } from './error-text'

describe('出错说明和详情', () => {
  const failure = (change: Partial<AgentFailure>): AgentFailure => ({
    kind: 'unknown',
    retryable: false,
    service: null,
    status: null,
    reason: null,
    action: null,
    detail: null,
    ...change,
  })
  const BODY = '{\n  "error": {\n    "message": "Bad Request"\n  },\n  "status": 400\n}'

  it('按归类写一句中文原因，原文、补充、归类和重试次数进详情，不拿 JSON 的第一行当标题', () => {
    const text = failureText(
      BODY,
      failure({
        kind: 'badRequest',
        retryable: true,
        service: 'OpenAI',
        status: 400,
        detail: 'codexErrorInfo: "badRequest"',
      }),
      5,
    )
    expect(errorParts(text)).toEqual({
      message: 'OpenAI 拒绝本次请求（400）',
      detail: `${BODY}\ncodexErrorInfo: "badRequest"\n归类：badRequest（可重试）\n已自动重试 5 次`,
    })
  })

  it('当前和旧的输入失败保留详情，恢复失败明确停下', () => {
    const failed = failure({ kind: 'badRequest', codexInputSession: 'native-1' })
    expect(errorParts(failureText(BODY, failed, 0, true)).message).toContain('接着做')
    expect(errorParts(failureText(BODY, undefined, 0, true)).detail).toBe(BODY)
    expect(failureTitle(failed)).not.toContain('接着做')
    expect(failureTitle({ ...failed, recoveryFailed: true })).toContain('已停止')
  })

  it('各类的标题', () => {
    expect(failureTitle(failure({ kind: 'contextWindow', status: 400 }))).toBe(
      '会话已超出模型的上下文上限，请新建会话继续',
    )
    expect(failureTitle(failure({ kind: 'network' }))).toBe('与模型服务的连接断开')
    expect(failureTitle(failure({ kind: 'rateLimit', service: 'Anthropic', status: 429 }))).toBe(
      'Anthropic 限流，请求太频繁（429）',
    )
    expect(failureTitle(failure({ kind: 'unknown' }))).toBe('本轮出错')
  })

  it('工作台写过原因的用原因当标题，详情里不再重复', () => {
    const text = failureText('Codex 登录已失效\n401', failure({ kind: 'auth', reason: 'Codex 登录已失效' }))
    expect(errorParts(text)).toEqual({ message: 'Codex 登录已失效', detail: '401\n归类：auth' })
  })

  it('旧事件没有归类：中文的原因照写，英文的原始报错收进详情', () => {
    expect(turnErrorText('工作台重启了，这一轮没有做完')).toBe('本轮出错：工作台重启了，这一轮没有做完')
    expect(errorParts(failureText('Claude Code process exited with code 1', undefined))).toEqual({
      message: '本轮出错',
      detail: 'Claude Code process exited with code 1',
    })
  })
})

describe('请求工作台出错', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('连不上时写中文的原因和下一步，浏览器的原话放进详情', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
    const failure = await api('/api/projects').catch((error: ApiError) => error)
    expect(failure).toBeInstanceOf(ApiError)
    expect(errorParts((failure as ApiError).message)).toEqual({ message: UNREACHABLE(), detail: 'Failed to fetch' })
  })

  it('回的不是 JSON 时写“没有正常回应”，状态码放进详情', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('<html>', { status: 502, statusText: 'Bad Gateway' })))
    const failure = (await api('/api/projects').catch((error: ApiError) => error)) as ApiError
    expect(failure.status).toBe(502)
    expect(errorParts(failure.message)).toEqual({ message: BAD_RESPONSE(), detail: 'HTTP 502 Bad Gateway' })
  })

  it('工作台写明的原因照原样', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ error: '没有这个插件' }, { status: 404 })))
    const failure = (await api('/api/projects').catch((error: ApiError) => error)) as ApiError
    expect(failure.message).toBe('没有这个插件')
  })
})
