import { describe, expect, it } from 'vitest'
import { until } from '../testing.ts'
import { CodexRpcError, JsonLineRpc, METHOD_NOT_FOUND } from './codex-rpc.ts'

function harness(request: (method: string, params: unknown) => Promise<unknown> = async () => ({})) {
  const lines: string[] = []
  const notifications: [string, unknown][] = []
  const rpc = new JsonLineRpc((line) => lines.push(line), {
    notification: (method, params) => notifications.push([method, params]),
    request: (method, params) => request(method, params),
  })
  const sent = () => lines.map((line) => JSON.parse(line) as Record<string, unknown>)
  return { rpc, lines, notifications, sent }
}

describe('Codex 的 stdio 协议', () => {
  it('每行一个 JSON 对象，没有 jsonrpc 字段，按 id 配对回复', async () => {
    const { rpc, lines, sent } = harness()
    const first = rpc.request<{ ok: number }>('model/list', { cursor: null })
    const second = rpc.request('account/read', {})
    expect(lines.every((line) => line.endsWith('\n') && !line.slice(0, -1).includes('\n'))).toBe(true)
    expect(sent()).toEqual([
      { id: 1, method: 'model/list', params: { cursor: null } },
      { id: 2, method: 'account/read', params: {} },
    ])
    rpc.receive(JSON.stringify({ id: 2, result: { account: null } }))
    rpc.receive(JSON.stringify({ id: 1, result: { ok: 1 } }))
    await expect(first).resolves.toEqual({ ok: 1 })
    await expect(second).resolves.toEqual({ account: null })
  })

  it('错误回复变成异常；坏行忽略', async () => {
    const { rpc } = harness()
    const pending = rpc.request('turn/start', {})
    rpc.receive('not json')
    rpc.receive(JSON.stringify({ id: 1, error: { code: -32600, message: 'bad' } }))
    await expect(pending).rejects.toBeInstanceOf(CodexRpcError)
  })

  it('通知交给处理函数；服务端的请求在同一个 id 上回复', async () => {
    const { rpc, notifications, sent } = harness(async (method) => {
      if (method === 'item/commandExecution/requestApproval') return { decision: 'decline' }
      throw new CodexRpcError({ code: METHOD_NOT_FOUND, message: 'no' })
    })
    rpc.receive(JSON.stringify({ method: 'turn/started', params: { threadId: 't' } }))
    expect(notifications).toEqual([['turn/started', { threadId: 't' }]])
    rpc.receive(JSON.stringify({ id: 'abc', method: 'item/commandExecution/requestApproval', params: {} }))
    rpc.receive(JSON.stringify({ id: 7, method: 'attestation/generate', params: {} }))
    await until(() => sent().length === 2)
    expect(sent()).toEqual([
      { id: 'abc', result: { decision: 'decline' } },
      { id: 7, error: { code: METHOD_NOT_FOUND, message: 'no' } },
    ])
  })

  it('进程退出时，没回复的请求都失败，之后的请求直接失败', async () => {
    const { rpc } = harness()
    const pending = rpc.request('turn/start', {})
    rpc.close(new Error('codex app-server 退出了'))
    await expect(pending).rejects.toThrow('退出了')
    await expect(rpc.request('x')).rejects.toThrow('退出了')
  })
})
