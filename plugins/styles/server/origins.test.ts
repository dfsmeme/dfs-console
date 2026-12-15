import { describe, expect, it } from 'vitest'
import { HostOrigins } from './origins.ts'

function originsAnswering(answer: () => Response | Promise<Response>) {
  return new HostOrigins({ get: async () => answer(), callPlugin: async () => answer() })
}

const thread = (state: string) =>
  Response.json({ id: 'thr_1', projectId: 'prj_1', title: '整理风格', parentId: null, state })

describe('问工作台整理的会话怎样了', () => {
  it('助手在做或在等负责人算还在做，空闲算停了，查不到算删了', async () => {
    expect(await originsAnswering(() => thread('running')).threadState('thr_1')).toBe('working')
    expect(await originsAnswering(() => thread('waiting')).threadState('thr_1')).toBe('working')
    expect(await originsAnswering(() => thread('idle')).threadState('thr_1')).toBe('stopped')
    expect(
      await originsAnswering(() => Response.json({ error: '没有这个对话' }, { status: 404 })).threadState('thr_1'),
    ).toBe('gone')
  })

  it('不在工作台里、工作台出错或回的格式不对时说不知道', async () => {
    expect(
      await originsAnswering(() => {
        throw new Error('不在工作台里')
      }).threadState('thr_1'),
    ).toBeNull()
    expect(await originsAnswering(() => Response.json({}, { status: 500 })).threadState('thr_1')).toBeNull()
    expect(await originsAnswering(() => thread('busy')).threadState('thr_1')).toBeNull()
  })
})
