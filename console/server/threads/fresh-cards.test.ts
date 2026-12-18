import { assetSource } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import type { ToolList } from '../plugins/agent-tools.ts'
import { rewriteToolRefs, sourcesOf, toolRefs } from './fresh-cards.ts'

const SERVERS = new Set(['assets', 'editor'])
const ID = 'ast_01JD0000000000000000000001'

describe('卡片里点名的工具（0203）', () => {
  it('只认这个会话有的插件名开头的 `插件/工具`，路径不算', () => {
    expect(toolRefs('用 `assets/get_asset`，放进 `references/a.mp3`，再 `editor/add_asset`', SERVERS)).toEqual([
      { server: 'assets', tool: 'get_asset' },
      { server: 'editor', tool: 'add_asset' },
    ])
  })

  it('有的换成助手看到的名字，没有的整行去掉，别的行原样', () => {
    const lists = new Map<string, ToolList>([
      ['assets', { ok: true, tools: new Set(['get_asset']) }],
      ['editor', { ok: false, error: '起不来' }],
    ])
    const text = [
      '名字',
      '- 要详情：`assets/get_asset`',
      '- 用进工程：`editor/add_asset`',
      '- 转写：`assets/transcribe_asset`',
      '- 路径 `references/a.mp3`',
    ].join('\n')
    expect(rewriteToolRefs(text, SERVERS, lists, (server, tool) => `mcp__${server}__${tool}`)).toBe(
      ['名字', '- 要详情：`mcp__assets__get_asset`', '- 路径 `references/a.mp3`'].join('\n'),
    )
  })

  it('有来源用来源；旧卡片没有来源时从正文认素材 ID，去重', () => {
    expect(sourcesOf({ source: assetSource(ID), text: '' })).toEqual([assetSource(ID)])
    expect(sourcesOf({ text: `- 素材 ID：${ID}\n又写了一次 ${ID}` })).toEqual([assetSource(ID)])
    expect(sourcesOf({ text: '没有 ID' })).toEqual([])
  })
})
