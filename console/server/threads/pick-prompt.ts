import type { Language, PickInfo, SourceLocation } from '@dfs/contracts'
import { frameSeconds, timecode } from '../../shared/timecode.ts'
import { instructionsAgentText } from '../agent-text/threads/instructions.ts'

export function pickImageNote(language: Language) {
  return instructionsAgentText[language].pick.image
}

function where(at: SourceLocation) {
  return `${at.file}:${at.line}:${at.column}`
}

function componentLine(component: PickInfo['components'][number], language: Language) {
  const text = instructionsAgentText[language].pick
  const used = component.at ? text.usedAt(where(component.at)) : text.composed
  const returns = component.returns ? text.returns(where(component.returns)) : ''
  return text.component(component.name, used, returns)
}

export function pickDetails(pick: PickInfo, imageNote: string | null, language: Language = 'zh') {
  const text = instructionsAgentText[language].pick
  const { composition, frame, target } = pick
  const lines = [
    text.header,
    text.composition(
      composition.id,
      composition.width,
      composition.height,
      composition.fps,
      frame,
      String(frameSeconds(frame, composition.fps)),
      timecode(frame, composition.fps),
    ),
    text.target(target.name, pick.text ?? null),
  ]
  if (target.at)
    lines.push(target.kind === 'component' ? text.usedHere(where(target.at)) : text.writtenAt(where(target.at)))
  if (pick.components.length) {
    lines.push(text.components, ...pick.components.map((component) => componentLine(component, language)))
  }
  if (pick.box) {
    const { x, y, width, height } = pick.box
    lines.push(text.box(Math.round(x), Math.round(y), Math.round(width), Math.round(height)))
  }
  lines.push(text.source)
  if (imageNote) lines.push(imageNote)
  return lines
}

export function pickPrompt(
  pick: PickInfo,
  request: string,
  withImage: boolean,
  context: string | null = null,
  language: Language = 'zh',
) {
  const text = instructionsAgentText[language].pick
  const lines = pickDetails(pick, withImage ? text.image : null, language)
  if (context) lines.push('', text.context, context)
  lines.push('', text.request, request)
  return lines.join('\n')
}
