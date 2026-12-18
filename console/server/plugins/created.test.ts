import { IncomingMessage } from 'node:http'
import { Socket } from 'node:net'
import { describe, expect, it, vi } from 'vitest'
import { cardsInMcpResponse, createdInMcpResponse, watchToolMeta } from './created.ts'

const meta = { 'dfs/created': [{ window: 'storyboard', params: { panel: 'p1' } }] }

function response(result: unknown, id = 1) {
  return { jsonrpc: '2.0', id, result }
}

it('只有唯一成功且编号相符的工具返回能结束写入区间，无需卡片', async () => {
  const complete = vi.fn(async () => {})
  const success = response({ content: [] })
  const receive = async (body: unknown) => {
    const reply = new IncomingMessage(new Socket())
    reply.statusCode = 200
    reply.headers['content-type'] = 'application/json'
    const output = watchToolMeta(reply, vi.fn(), { id: 1, complete })
    const text = JSON.stringify(body)
    reply.push(Buffer.from(text))
    reply.push(null)
    expect(Buffer.concat((await output?.toArray()) ?? []).toString()).toBe(text)
    reply.destroy()
  }
  await receive(response({ content: [] }, 2))
  await receive(response({ isError: true, content: [] }))
  await receive({ jsonrpc: '2.0', id: 1, error: { code: -1 } })
  await receive([success, success])
  await receive(response({}))
  expect(complete).not.toHaveBeenCalled()
  await receive(success)
  expect(complete).toHaveBeenCalledTimes(1)
})

describe('工具返回里的建成声明', () => {
  it('JSON 的返回：取 result._meta 里的 dfs/created', () => {
    const body = JSON.stringify(response({ content: [], _meta: meta }))
    expect(createdInMcpResponse(body, 'application/json')).toEqual(meta['dfs/created'])
  })

  it('一次回好几条（批量）按先后都取', () => {
    const second = { 'dfs/created': [{ window: 'styles', params: { style: 'sty_1' } }] }
    const body = JSON.stringify([response({ content: [], _meta: meta }), response({ content: [], _meta: second }, 2)])
    expect(createdInMcpResponse(body, 'application/json; charset=utf-8').map((target) => target.window)).toEqual([
      'storyboard',
      'styles',
    ])
  })

  it('事件流的返回：每个 data 行一条', () => {
    const body = `event: message\ndata: ${JSON.stringify(response({ content: [], _meta: meta }))}\n\n`
    expect(createdInMcpResponse(body, 'text/event-stream')).toEqual(meta['dfs/created'])
  })

  it('出错的结果、没有声明的、写错的、不是 JSON 的都不算', () => {
    expect(
      createdInMcpResponse(JSON.stringify(response({ content: [], isError: true, _meta: meta })), 'application/json'),
    ).toEqual([])
    expect(createdInMcpResponse(JSON.stringify(response({ content: [] })), 'application/json')).toEqual([])
    expect(
      createdInMcpResponse(
        JSON.stringify(response({ content: [], _meta: { 'dfs/created': 'storyboard' } })),
        'application/json',
      ),
    ).toEqual([])
    expect(createdInMcpResponse('{oops', 'application/json')).toEqual([])
    expect(createdInMcpResponse(JSON.stringify(response({ _meta: meta })), 'text/plain')).toEqual([])
  })
})

describe('工具返回里的插件卡片', () => {
  it('取 result._meta 里的 dfs/card，出错的、写错的不算', () => {
    const card = { window: 'styles', params: { proposals: 'prb_1' }, title: '风格提议' }
    const body = JSON.stringify(response({ content: [], _meta: { 'dfs/card': card } }))
    expect(cardsInMcpResponse(body, 'application/json')).toEqual([card])
    const failed = JSON.stringify(response({ content: [], isError: true, _meta: { 'dfs/card': card } }))
    expect(cardsInMcpResponse(failed, 'application/json')).toEqual([])
    const wrong = JSON.stringify(response({ content: [], _meta: { 'dfs/card': { window: 'styles' } } }))
    expect(cardsInMcpResponse(wrong, 'application/json')).toEqual([])
  })
})
