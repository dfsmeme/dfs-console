import { copyOf, listSeparator, type RefKind, refHandoffId } from '@dfs/contracts'
import type { PanelView } from '../../../shared/api'
import { refCardAgentText } from '../agent-text/board/ref-card'
import { refCardCopy } from '../copy/board/ref-card'
import { findShot, shotVoice, titleAt, voiceOf } from './format'

const HEAD_CHARS = 80

function head(text: string) {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > HEAD_CHARS ? `${line.slice(0, HEAD_CHARS)}…` : line
}

export interface RefCard {
  kind: RefKind
  title: string
  text: string
  handoff: string
}

export function refCard(panels: readonly PanelView[], id: string): RefCard | null {
  const say = copyOf(refCardAgentText)
  const at = panels.findIndex((panel) => panel.id === id)
  const panel = panels[at]
  if (panel) {
    const voice = head(voiceOf(panel))
    const lines = [
      say.panelIntro(at + 1, panel.name),
      say.idLine(panel.id),
      ...(voice ? [say.voiceLine(voice)] : []),
      ...(panel.shots.length ? [say.shotsLine(panel.shots.map((shot) => shot.number).join(listSeparator()))] : []),
      say.toolNote,
    ]
    return {
      kind: 'panel',
      title: copyOf(refCardCopy).panelTitle(titleAt(panel, at)),
      text: lines.join('\n'),
      handoff: refHandoffId('panel', panel.id),
    }
  }
  const found = findShot(panels, id)
  if (!found) return null
  const { shot } = found
  const voice = head(shotVoice(found.panel, shot))
  const picture = head(shot.picture)
  const lines = [
    say.shotIntro(found.panelAt + 1, shot.number),
    say.idLine(shot.id),
    ...(voice ? [say.voiceLine(voice)] : []),
    ...(picture ? [say.pictureLine(picture)] : []),
    say.toolNote,
  ]
  return {
    kind: 'shot',
    title: copyOf(refCardCopy).shotTitle(shot.number),
    text: lines.join('\n'),
    handoff: refHandoffId('shot', shot.id),
  }
}
