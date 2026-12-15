import { copyOf, type RefKind, refHandoffId } from '@dfs/contracts'
import { shotCardAgentText } from './agent-text/shot-card.ts'

const HEAD_CHARS = 80
const TITLE_CHARS = 24

export function head(text: string, chars = HEAD_CHARS) {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > chars ? `${line.slice(0, chars)}…` : line
}

export function shotTitle(number: number, name: string) {
  const code = `S${String(number).padStart(2, '0')}`
  const short = head(name, TITLE_CHARS)
  return short ? `${code} ${short}` : code
}

export interface RefCard {
  kind: RefKind
  title: string
  text: string
  handoff: string
}

export function shotCard(shot: { id: string; number: number; voice: string; name: string }): RefCard {
  const say = copyOf(shotCardAgentText)
  const voice = head(shot.voice)
  return {
    kind: 'shot',
    title: shotTitle(shot.number, shot.name),
    text: [say.refShot(shot.number), say.refId(shot.id), ...(voice ? [say.refVoice(voice)] : []), say.refTool].join(
      '\n',
    ),
    handoff: refHandoffId('shot', shot.id),
  }
}
