import type { StyleFreedom } from '@dfs/contracts'
import { agentCopy } from './agent-language.ts'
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
export const lookLayer = () => say().lookLayer
export const uncovered = () => say().uncovered
export const seeExamples = () => say().seeExamples
export const noStyle = () => say().noStyle
export const lookAgain = () => say().lookAgain
export const drawnNext = () => say().drawnNext
export const keyframeFormat = () => say().keyframeFormat

export function inheritedNote(project: string | null, styleName: string | null) {
  return say().inherited(project, styleName)
}
