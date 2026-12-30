import { expectBilingualTools } from '@dfs/plugin-server/test-agent'
import { it } from 'vitest'
import { MCP_INSTRUCTIONS, toolsFor } from './mcp.ts'

it('中英文工具的参数约束相同，说明不同，英文说明和参数中没有中文', () => {
  expectBilingualTools(toolsFor, MCP_INSTRUCTIONS)
})
