import { describe, expect, it } from 'vitest'
import { cardsInMcpResponse, createdInMcpResponse } from './created.ts'

const meta = { 'dfs/created': [{ window: 'storyboard', params: { panel: 'p1' } }] }

function response(result: unknown, id = 1) {
  return { jsonrpc: '2.0', id, result }
}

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
