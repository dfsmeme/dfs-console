import type { StyleFreedom } from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import { guideText } from './agent-text/mcp-guide.ts'

const say = () => agentCopy(guideText)

export const mcpInstructions = () => say().mcpInstructions
export const baseline = (): readonly string[] => say().baseline
export const mainUsage = () => say().mainUsage
export const freedomNote = (freedom: StyleFreedom) => say().freedom[freedom]
export const noMain = () => say().noMain
export const mainDeclined = () => say().mainDeclined
export const mainChanged = () => say().mainChanged
export const brandLayer = () => say().brandLayer
export const noStyle = () => say().noStyle

export function inheritedNote(project: string | null, styleName: string | null) {
  return say().inherited(project, styleName)
}
