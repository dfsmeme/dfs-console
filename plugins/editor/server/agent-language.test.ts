import { expectBilingualTools } from '@dfs/plugin-server/test-agent'
import { it } from 'vitest'
import { checkTool } from './checks/tool.ts'
import { addAssetTool, grabTool, instructionsFor } from './mcp.ts'
import { renderToolsList } from './renders/tools.ts'

it('中英文工具的参数约束相同，说明不同，英文说明和参数中没有中文', () => {
  expectBilingualTools(
    () => [grabTool(1568), addAssetTool([]), ...renderToolsList(), checkTool()],
    () => instructionsFor(true),
  )
})
