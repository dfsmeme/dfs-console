import { agentCopy } from '@dfs/plugin-server/agent-language'
import { guideText } from './agent-text/mcp-guide.ts'

const say = () => agentCopy(guideText)

export const mcpInstructions = () => say().mcpInstructions
export const keyframeFormat = () => say().keyframeFormat
