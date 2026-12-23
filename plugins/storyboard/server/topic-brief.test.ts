import { ASSET_A, cleanTempDirs, PROJECT_ID } from '@dfs/plugin-server/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { TopicsClient } from './host-client.ts'
import { StoryboardTools, TOOL } from './mcp.ts'
import { agent, HUB, setup } from './testing.ts'

afterEach(cleanTempDirs)

const BRIEF = {
  projectId: PROJECT_ID,
  title: 'AI 工具实测',
  brief: '只讲实测',
  outline: {
    id: 'o1',
    title: '三个任务',
    hook: '同一份表给三个工具',
    sections: [
      { point: '整理', evidence: '录屏' },
      { point: '对账', evidence: '截图' },
    ],
    ending: '怎么选',
  },
  materials: [{ kind: 'recording', text: '录屏', assetId: ASSET_A }],
}

function reading(respond: () => Response) {
  const s = setup()
  agent(s, [structuredClone(HUB)])
  const paths: string[] = []
  const fetch = async (input: string | URL | Request) => {
    paths.push(String(input))
    return respond()
  }
  const topics = new TopicsClient({ hostUrl: 'http://127.0.0.1:1', token: 'token', fetch }, PROJECT_ID)
  const tools = new StoryboardTools(s.service, null, null, { topics })
  return {
    paths,
    read: async () => JSON.parse(((await tools.call(TOOL.getStoryboard, {})).content[0] as { text: string }).text),
  }
}

describe('读分镜时带上选题', () => {
  it('有选定大纲时给出商单、大纲和资料', async () => {
    const { paths, read } = reading(() => Response.json({ brief: BRIEF }))
    const { projectId, ...shown } = BRIEF
    expect((await read()).topic).toMatchObject(shown)
    expect(paths[0]).toContain(`/topics/api/brief?project=${projectId}`)
  })

  it.each([
    ['还没选定', () => Response.json({ brief: null })],
    ['插件不可用', () => new Response('', { status: 404 })],
    ['别的项目', () => Response.json({ brief: { ...BRIEF, projectId: 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8SA' } })],
    ['写坏了', () => Response.json({ brief: { title: 1 } })],
  ])('%s时照旧读得到分镜', async (_name, respond) => {
    const board = await reading(respond).read()
    expect(board.topic).toBeUndefined()
    expect(board.panels).toHaveLength(2)
  })
})
