import { describe, expect, it } from 'vitest'
import { filterToolsList, isToolsList, threadAudiences } from './tool-audience.ts'

const tools = [{ name: 'a' }, { name: 'b', _meta: { 'dfs/audience': 'climb' } }]

describe('场合', () => {
  it('认出 tools/list 请求，批量里有也算', () => {
    expect(isToolsList(Buffer.from('{"jsonrpc":"2.0","id":1,"method":"tools/list"}'))).toBe(true)
    expect(isToolsList(Buffer.from('[{"method":"ping"},{"method":"tools/list"}]'))).toBe(true)
    expect(isToolsList(Buffer.from('{"method":"tools/call"}'))).toBe(false)
    expect(isToolsList(Buffer.from('not json'))).toBe(false)
  })

  it('JSON 和事件流的回复都过滤，别的内容原样', () => {
    const message = JSON.stringify({ jsonrpc: '2.0', id: 1, result: { tools } })
    expect(JSON.parse(filterToolsList(message, 'application/json', new Set())).result.tools).toEqual([{ name: 'a' }])
    const stream = filterToolsList(
      `event: message\r\ndata: ${message}\r\n\r\n`,
      'text/event-stream',
      new Set(['climb']),
    )
    expect(stream.startsWith('event: message\r\ndata: ')).toBe(true)
    expect(JSON.parse(stream.split('\r\n')[1]?.slice(5) ?? '').result.tools).toEqual(tools)
    expect(filterToolsList('oops', 'application/json', new Set())).toBe('oops')
  })

  it('会话的场合：交来时记下的，加上爬坡里改的一方', () => {
    expect([...threadAudiences(null, false)]).toEqual([])
    expect([...threadAudiences('curation', false)]).toEqual(['curation'])
    expect([...threadAudiences(null, true)]).toEqual(['climb'])
  })
})
