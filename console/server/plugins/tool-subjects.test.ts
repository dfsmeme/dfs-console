import { describe, expect, it } from 'vitest'
import type { ThreadItem } from '../../shared/api.ts'
import { agyToolItem } from '../agents/antigravity-mapping.ts'
import { claudeToolItem } from '../agents/claude-mapping.ts'
import { codexThreadItem } from '../agents/codex-mapping.ts'
import { piToolItem } from '../agents/pi-mapping.ts'
import { ToolSubjects, toolCallsIn } from './tool-subjects.ts'

const ARGS = { asset_id: 'ast_01M95PTGJ7YES87HWQB2D8KD88', times: [1, 5], size: 'small' }

function tool(item: ThreadItem | null) {
  if (item?.type !== 'tool') throw new Error(`不是工具条目：${JSON.stringify(item)}`)
  return item
}

describe('按参数对上调用', () => {
  const subjects = new ToolSubjects()
  const body = Buffer.from(
    JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'look_at_asset', arguments: ARGS } }),
  )
  const [call] = toolCallsIn(body)
  subjects.remember('thr_a', `assets/${call?.name}`, call?.args, 'r01.mov')

  it('四家 provider 报的条目都对得上', () => {
    const items = [
      claudeToolItem('mcp__assets__look_at_asset', { size: 'small', times: [1, 5], asset_id: ARGS.asset_id }),
      codexThreadItem(
        {
          type: 'mcpToolCall',
          id: 'c1',
          server: 'assets',
          tool: 'look_at_asset',
          arguments: ARGS,
          status: 'completed',
        },
        'completed',
      ),
      agyToolItem(
        {
          name: 'mcp_assets_look_at_asset',
          status: 'completed',
          rawInput: { ...ARGS, times: ['1', '5'], toolSummary: '看素材' },
        },
        ['assets'],
      ),
      piToolItem({ name: 'mcp__assets__look_at_asset', args: ARGS, changes: null }, 'completed', null, false, [
        'assets',
      ]),
    ].map(tool)
    expect(items.map((item) => item.name)).toEqual(Array(4).fill('assets/look_at_asset'))
    for (const item of items) expect(subjects.find('thr_a', item.name, item.input)).toBe('r01.mov')
  })

  it('参数不一样、会话不一样的不补', () => {
    const other = tool(claudeToolItem('mcp__assets__look_at_asset', { ...ARGS, size: 'large' }))
    expect(subjects.find('thr_a', other.name, other.input)).toBeNull()
    expect(subjects.find('thr_b', 'assets/look_at_asset', JSON.stringify(ARGS))).toBeNull()
  })

  it('只认 tools/call，批量的按 id 分开', () => {
    const batch = Buffer.from(
      JSON.stringify([
        { jsonrpc: '2.0', id: 1, method: 'tools/list' },
        { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'a', arguments: {} } },
        { jsonrpc: '2.0', method: 'tools/call', params: { name: 'b' } },
      ]),
    )
    expect(toolCallsIn(batch)).toEqual([{ id: 2, name: 'a', args: {} }])
    expect(toolCallsIn(Buffer.from('not json'))).toEqual([])
    expect(toolCallsIn(undefined)).toEqual([])
  })
})
